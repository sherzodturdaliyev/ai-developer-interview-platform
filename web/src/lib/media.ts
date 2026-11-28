import { api } from "./api";

export interface RecordingConfig {
  storage: string;
  maxMb: number;
  videoBitrate: number;
  retentionDays: number;
  consentVersion: string;
  consentText: string;
  proctoring: { minIntervalSec: number; maxFrames: number };
}

const VIDEO_TYPES = ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm", "video/mp4"];
const AUDIO_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];

function firstSupported(types: string[]): string | null {
  if (typeof MediaRecorder === "undefined") return null;
  if (typeof MediaRecorder.isTypeSupported !== "function") return types[types.length - 1] ?? null;
  return types.find((t) => MediaRecorder.isTypeSupported(t)) ?? null;
}
export const pickVideoType = () => firstSupported(VIDEO_TYPES);
export const pickAudioType = () => firstSupported(AUDIO_TYPES);

export const cameraSupported = () => typeof navigator !== "undefined" && !!navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined";

export function stopStream(stream: MediaStream | null) {
  stream?.getTracks().forEach((t) => t.stop());
}

export function describeMediaError(e: unknown): string {
  const name = (e as { name?: string } | null)?.name;
  if (name === "NotAllowedError" || name === "SecurityError" || name === "PermissionDeniedError")
    return "Kamera yoki mikrofonga ruxsat berilmadi. Brauzer manzil satridagi qulf belgisini bosib, kamera va mikrofonga ruxsat bering, so'ng \"Qayta urinish\" tugmasini bosing.";
  if (name === "NotFoundError" || name === "OverconstrainedError") return "Kamera yoki mikrofon topilmadi. Qurilmani ulang va qayta urinib ko'ring.";
  if (name === "NotReadableError") return "Kamera boshqa dastur tomonidan band. Boshqa dasturlarni yoping va qayta urinib ko'ring.";
  return "Kamera yoki mikrofonni yoqib bo'lmadi. Brauzerni yangilab, qayta urinib ko'ring.";
}

export const UNSUPPORTED_MESSAGE =
  "Bu brauzer kamera va video yozuvni qo'llab-quvvatlamaydi. Intervyu uchun kamera majburiy. Chrome, Edge, Firefox yoki Safari ning yangi versiyasidan (HTTPS orqali) foydalaning.";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type UploadState = "idle" | "uploading" | "retrying" | "failed" | "limit";

// Records the camera stream in 5 s chunks and uploads them one at a time, in order, with retry.
export class RecordingUploader {
  private recorder: MediaRecorder | null = null;
  private queue: { seq?: number; blob: Blob }[] = [];
  private seq = 0;
  private ready: Promise<void> = Promise.resolve();
  private bytes = 0;
  private pumping: Promise<void> | null = null;
  private stopped = false;
  private startedAt = Date.now();
  readonly mimeType: string;
  uploaded = 0;
  failed = 0;

  constructor(
    private interviewId: string,
    private stream: MediaStream,
    private config: Pick<RecordingConfig, "maxMb" | "videoBitrate">,
    private onState: (s: UploadState) => void,
    private retryDelayMs = 1000,
  ) {
    this.mimeType = pickVideoType() ?? "video/webm";
  }

  // `after` is the previous uploader's finish(), so a camera reconnect continues the sequence after its last chunk.
  // The next seq comes from the server, so a new tab or cleared storage never reuses a seq.
  start(after?: Promise<unknown>): boolean {
    this.ready = (after ?? Promise.resolve())
      .catch(() => undefined)
      .then(() => api.get<{ recording: { nextSeq?: number } | null }>(`/interviews/${this.interviewId}/recording`))
      .then((r) => {
        this.seq = Math.max(this.seq, r.recording?.nextSeq ?? 0);
      })
      .catch(() => undefined);
    try {
      const rec = new MediaRecorder(this.stream, { mimeType: this.mimeType, videoBitsPerSecond: this.config.videoBitrate });
      rec.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) this.enqueue(e.data);
      };
      rec.start(5000);
      this.recorder = rec;
      return true;
    } catch {
      return false;
    }
  }

  get elapsedSec() {
    return Math.round((Date.now() - this.startedAt) / 1000);
  }

  private enqueue(blob: Blob) {
    if (this.stopped && !this.recorder) return;
    const limit = this.config.maxMb * 1024 * 1024 * 0.95;
    if (this.bytes + blob.size > limit) {
      // Stop gracefully before the server would reject the chunk.
      this.onState("limit");
      if (this.recorder && this.recorder.state !== "inactive") this.recorder.stop();
      return;
    }
    this.bytes += blob.size;
    this.queue.push({ blob });
    this.pumping ??= this.pump().finally(() => {
      this.pumping = null;
    });
  }

  private async pump() {
    await this.ready;
    while (this.queue.length > 0) {
      const item = this.queue[0]!;
      item.seq ??= this.seq++;
      let ok = false;
      for (let attempt = 0; attempt < 4 && !ok; attempt++) {
        this.onState(attempt === 0 ? "uploading" : "retrying");
        try {
          await api.postRaw(`/interviews/${this.interviewId}/recording/chunks?seq=${item.seq}`, item.blob, this.mimeType);
          ok = true;
        } catch (e) {
          if ((e as { status?: number }).status === 413) break;
          await sleep(this.retryDelayMs * 2 ** attempt);
        }
      }
      this.queue.shift();
      if (ok) this.uploaded++;
      else {
        this.failed++;
        this.onState("failed");
      }
    }
    if (this.failed === 0) this.onState("idle");
  }

  // Stops recording, waits for the upload queue and tells the server the recording is complete.
  async finish(): Promise<void> {
    this.stopped = true;
    const rec = this.recorder;
    if (rec && rec.state !== "inactive") {
      await new Promise<void>((resolve) => {
        rec.addEventListener("stop", () => resolve(), { once: true });
        try {
          rec.stop();
        } catch {
          resolve();
        }
      });
    }
    this.recorder = null;
    while (this.pumping) await this.pumping;
    if (this.uploaded + this.failed === 0) return;
    try {
      await api.post(`/interviews/${this.interviewId}/recording/finish`, { durationSec: this.elapsedSec });
    } catch {
      /* the interview itself must still complete */
    }
  }
}

// Draws the current video frame to a canvas (max 640 px wide) and returns a JPEG at quality 0.6.
export function captureFrame(video: HTMLVideoElement): Promise<Blob | null> {
  if (!video.videoWidth || !video.videoHeight) return Promise.resolve(null);
  const scale = Math.min(1, 640 / video.videoWidth);
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(video.videoWidth * scale);
  canvas.height = Math.round(video.videoHeight * scale);
  const ctx = canvas.getContext("2d");
  if (!ctx) return Promise.resolve(null);
  ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob((b) => resolve(b), "image/jpeg", 0.6));
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null;
  onerror: (() => void) | null;
  start(): void;
  stop(): void;
}
export function speechRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  const w = window as unknown as { SpeechRecognition?: new () => SpeechRecognitionLike; webkitSpeechRecognition?: new () => SpeechRecognitionLike };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

// Speaks the question: server TTS first, then browser speech synthesis. Returns how it was spoken.
export async function speakQuestion(interviewId: string, questionId: string, text: string, audioRef: { current: HTMLAudioElement | null }): Promise<"server" | "browser" | "none"> {
  try {
    const blob = await api.postBlob(`/interviews/${interviewId}/voice/speak`, { interviewQuestionId: questionId });
    if (typeof Audio === "undefined" || typeof URL.createObjectURL !== "function") throw new Error("no audio");
    const url = URL.createObjectURL(blob);
    const audio = new Audio(url);
    audio.onended = () => URL.revokeObjectURL(url);
    audioRef.current = audio;
    await audio.play();
    return "server";
  } catch {
    /* fall through to the browser voice */
  }
  if (typeof window !== "undefined" && "speechSynthesis" in window && typeof SpeechSynthesisUtterance !== "undefined") {
    const synth = window.speechSynthesis;
    const voices = synth.getVoices?.() ?? [];
    const voice = ["uz", "ru", "en"].map((l) => voices.find((v) => v.lang.toLowerCase().startsWith(l))).find(Boolean);
    const u = new SpeechSynthesisUtterance(text);
    if (voice) {
      u.voice = voice;
      u.lang = voice.lang;
    }
    synth.cancel();
    synth.speak(u);
    return "browser";
  }
  return "none";
}

export function stopSpeaking(audioRef: { current: HTMLAudioElement | null }) {
  audioRef.current?.pause();
  if (typeof window !== "undefined" && "speechSynthesis" in window) window.speechSynthesis.cancel();
}
