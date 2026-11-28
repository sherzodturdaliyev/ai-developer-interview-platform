import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, ApiError } from "../lib/api";
import { useAsync } from "../lib/useAsync";
import { SECTION } from "../lib/labels";
import { Badge, Button, Card, ErrorBox, Field, Select, Spinner, Textarea } from "../ui";
import { CameraAccess } from "../components/CameraAccess";
import {
  RecordingUploader,
  captureFrame,
  pickAudioType,
  speakQuestion,
  speechRecognitionCtor,
  stopSpeaking,
  stopStream,
  type RecordingConfig,
  type UploadState,
} from "../lib/media";

interface Interview {
  id: string;
  status: string;
  durationMinutes: number;
  maxQuestions: number;
  startedAt: string | null;
}
interface Question {
  id: string;
  position: number;
  prompt: string;
  type: string | null;
  topics: string[];
  difficulty: number;
  source: "AI_GENERATED" | "BANK";
  totalQuestions: number;
}
type Next = { done: true; reason: "limit" | "time" } | { done: false; question: Question };

export const formatRemaining = (ms: number) => {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

function useRemaining(startedAt: string | null, minutes: number) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!startedAt) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [startedAt]);
  return startedAt ? new Date(startedAt).getTime() + minutes * 60_000 - now : null;
}

export function InterviewRoom() {
  const { id = "" } = useParams();
  const { data, error, loading, reload } = useAsync(() => api.get<{ interview: Interview }>(`/interviews/${id}`), [id]);
  const [question, setQuestion] = useState<Question | null>(null);
  const [finished, setFinished] = useState<null | "limit" | "time" | "completed">(null);
  const [actionError, setActionError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [stream, setStream] = useState<MediaStream | null>(null);
  const [cameraLost, setCameraLost] = useState(false);
  const [consent, setConsent] = useState(false);
  const config = useAsync(() => api.get<RecordingConfig>("/recordings/config"), []);
  const preview = useRef<HTMLVideoElement>(null);
  const session = useRef<RecordingUploader | null>(null);
  const lastFinish = useRef<Promise<void> | null>(null);
  const [upload, setUpload] = useState<UploadState>("idle");
  const [proctoring, setProctoring] = useState<"active" | "unavailable">("active");
  const interview = data?.interview;
  const remaining = useRemaining(interview?.startedAt ?? null, interview?.durationMinutes ?? 0);

  const loadNext = useCallback(
    async (bank = false) => {
      setBusy(true);
      setActionError(null);
      try {
        const r = await api.post<Next>(`/interviews/${id}/questions/next${bank ? "?source=bank" : ""}`);
        if (r.done) {
          setQuestion(null);
          setFinished(r.reason);
        } else setQuestion(r.question);
      } catch (e) {
        setActionError(e as ApiError);
      } finally {
        setBusy(false);
      }
    },
    [id],
  );

  useEffect(() => {
    if (interview?.status === "IN_PROGRESS") void loadNext();
    if (interview?.status === "COMPLETED") setFinished("completed");
  }, [interview?.status, loadNext]);

  const inProgress = interview?.status === "IN_PROGRESS";
  const cameraOk = !!stream && !cameraLost;
  const startedAt = interview?.startedAt ?? null;

  useEffect(() => {
    if (preview.current) preview.current.srcObject = stream;
  });

  // Stop the camera when leaving the page.
  useEffect(() => () => stopStream(stream), [stream]);

  // Recording, proctoring frames and client-side events run only while the interview is in progress.
  useEffect(() => {
    if (!inProgress || !stream || !config.data) return;
    const cfg = config.data;
    const t0 = startedAt ? new Date(startedAt).getTime() : Date.now();
    const offset = () => Math.max(0, Math.round((Date.now() - t0) / 1000));
    const sendEvent = (type: "CAMERA_BLOCKED" | "CAMERA_LOST" | "TAB_HIDDEN") => {
      api.post(`/interviews/${id}/proctoring/events`, { type, offsetSec: offset() }).catch(() => undefined);
    };
    const uploader = new RecordingUploader(id, stream, cfg, setUpload);
    uploader.start(lastFinish.current ?? undefined);
    session.current = uploader;

    const track = stream.getVideoTracks()[0];
    const onEnded = () => {
      setCameraLost(true);
      sendEvent("CAMERA_LOST");
    };
    track?.addEventListener("ended", onEnded);
    const onVisibility = () => {
      if (document.visibilityState === "hidden") sendEvent("TAB_HIDDEN");
    };
    document.addEventListener("visibilitychange", onVisibility);

    // Proctoring failures never block the interview.
    let sending = false;
    const timer = setInterval(async () => {
      const video = preview.current;
      if (sending || !video) return;
      sending = true;
      try {
        const frame = await captureFrame(video);
        if (!frame) return;
        const r = await api.postRaw<{ status: string }>(`/interviews/${id}/proctoring/frame?offsetSec=${offset()}`, frame, "image/jpeg");
        setProctoring(r.status === "unavailable" ? "unavailable" : "active");
      } catch {
        setProctoring("unavailable");
      } finally {
        sending = false;
      }
    }, Math.max(15, cfg.proctoring.minIntervalSec) * 1000);

    return () => {
      clearInterval(timer);
      track?.removeEventListener("ended", onEnded);
      document.removeEventListener("visibilitychange", onVisibility);
      if (session.current === uploader) {
        session.current = null;
        lastFinish.current = uploader.finish();
      }
    };
  }, [inProgress, stream, config.data, id, startedAt]);

  async function start() {
    if (!config.data || !consent || !cameraOk) return;
    setBusy(true);
    setActionError(null);
    try {
      await api.post(`/interviews/${id}/consent`, { accepted: true, consentVersion: config.data.consentVersion });
      await api.post(`/interviews/${id}/start`);
      await reload();
    } catch (e) {
      setActionError(e as ApiError);
    } finally {
      setBusy(false);
    }
  }
  async function complete() {
    setBusy(true);
    setActionError(null);
    try {
      const active = session.current;
      session.current = null;
      await active?.finish();
      await api.post(`/interviews/${id}/complete`);
      stopStream(stream);
      setStream(null);
      setQuestion(null);
      setFinished("completed");
    } catch (e) {
      setActionError(e as ApiError);
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <Spinner />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!interview) return null;

  return (
    <div className="space-y-4">
      <Link to="/dashboard" className="text-sm text-indigo-700 underline">Orqaga</Link>
      <Card title="Intervyu xonasi">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          {question && <Badge tone="blue">Savol {question.position} / {question.totalQuestions}</Badge>}
          {remaining !== null && interview.status === "IN_PROGRESS" && (
            <span role="timer" aria-label="Qolgan vaqt" className={`font-mono text-base font-semibold ${remaining < 60_000 ? "text-red-700" : ""}`}>
              {formatRemaining(remaining)}
            </span>
          )}
        </div>
      </Card>

      <ErrorBox error={actionError} />
      {actionError && (actionError.isAiNotConfigured || actionError.isAiUnavailable) && !question && (
        <Card>
          <p className="mb-2 text-sm">Zaxira savollar bankidan foydalanish mumkin. Bu savollar sun'iy intellekt tomonidan yaratilmagan, oldindan tayyorlangan savollardir.</p>
          <Button variant="secondary" disabled={busy} onClick={() => loadNext(true)}>Zaxira bankdan savol olish</Button>
        </Card>
      )}

      {(interview.status === "ASSIGNED" || inProgress) && (stream || cameraLost) && (
        <Card title="Kamera">
          <div className="flex flex-wrap items-start gap-3">
            <video ref={preview} autoPlay muted playsInline aria-label="Kamera ko'rinishi" className="w-56 rounded bg-black" />
            {inProgress && (
              <div className="space-y-1 text-sm">
                <p className="font-semibold text-red-700"><span aria-hidden>● </span>REC: video yozilmoqda</p>
                <p role="status" className="text-slate-600">
                  {upload === "retrying" ? "Yuklash qayta urinilmoqda..." : upload === "failed" ? "Ba'zi video bo'laklari yuklanmadi, yozuv to'liq bo'lmasligi mumkin." : upload === "limit" ? "Yozuv hajmi chegarasiga yetdi, video yozish to'xtatildi. Intervyu davom etadi." : "Yozuv yuklanmoqda"}
                </p>
                <p className="text-slate-600">{proctoring === "active" ? "Kamera tekshiruvi faol" : "Tekshiruv mavjud emas"}</p>
              </div>
            )}
          </div>
        </Card>
      )}

      {interview.status === "ASSIGNED" && (
        <PreStart
          interview={interview}
          config={config}
          consent={consent}
          setConsent={setConsent}
          cameraOk={cameraOk}
          onStream={(s) => {
            setStream(s);
            setCameraLost(false);
          }}
          busy={busy}
          onStart={start}
        />
      )}

      {inProgress && !cameraOk && (
        <Card title="Kamera kerak">
          <p role="alert" className="mb-3 text-sm text-red-800">
            {cameraLost ? "Kamera uzildi." : "Kamera yoqilmagan."} Intervyuni davom ettirish uchun kamera va mikrofon majburiy. Savollar kamera yoqilgandan keyin ko'rsatiladi.
          </p>
          <CameraAccess
            label="Kamerani qayta yoqish"
            onStream={(s) => {
              stopStream(stream);
              setStream(s);
              setCameraLost(false);
            }}
          />
        </Card>
      )}

      {question && inProgress && cameraOk && (
        <AnswerForm
          key={question.id}
          interviewId={id}
          stream={stream}
          question={question}
          busy={busy}
          onSubmit={async (content, format, language) => {
            setBusy(true);
            setActionError(null);
            try {
              await api.post(`/interviews/${id}/answers`, { interviewQuestionId: question.id, content, format, ...(format === "CODE" ? { language } : {}) });
              setNotice("Javob saqlandi.");
              await loadNext();
            } catch (e) {
              setActionError(e as ApiError);
              setBusy(false);
            }
          }}
        />
      )}
      {notice && !finished && <p role="status" className="text-sm text-emerald-700">{notice}</p>}

      {finished && finished !== "completed" && (
        <Card title={finished === "time" ? "Vaqt tugadi" : "Savollar tugadi"}>
          <p className="mb-3 text-sm">Intervyuni yakunlang. Hisobot HR va texnik rahbar ko'rib chiqqandan keyin ochiladi.</p>
          <Button onClick={complete} disabled={busy}>Intervyuni yakunlash</Button>
        </Card>
      )}
      {finished === "completed" && (
        <Card title="Intervyu yakunlandi">
          <p className="text-sm">Rahmat. Javoblaringiz baholanmoqda. Natija inson ko'rigidan keyin hisobot sifatida ochiladi.</p>
        </Card>
      )}
      {interview.status === "IN_PROGRESS" && question && remaining !== null && remaining <= 0 && (
        <Card title="Vaqt tugadi">
          <Button onClick={complete} disabled={busy}>Intervyuni yakunlash</Button>
        </Card>
      )}
    </div>
  );
}

function PreStart({
  interview,
  config,
  consent,
  setConsent,
  cameraOk,
  onStream,
  busy,
  onStart,
}: {
  interview: Interview;
  config: { data: RecordingConfig | null; error: ApiError | Error | null; reload: () => void; loading: boolean };
  consent: boolean;
  setConsent: (v: boolean) => void;
  cameraOk: boolean;
  onStream: (s: MediaStream) => void;
  busy: boolean;
  onStart: () => void;
}) {
  const c = config.data;
  return (
    <Card title="Boshlashdan oldin">
      <p className="mb-3 text-sm">Davomiyligi {interview.durationMinutes} daqiqa, ko'pi bilan {interview.maxQuestions} ta savol. Boshlaganingizdan keyin taymer to'xtamaydi.</p>
      {config.loading && <Spinner />}
      <ErrorBox error={config.error} onRetry={config.reload} />
      {c && (
        <div className="space-y-3 text-sm">
          <div className="whitespace-pre-wrap break-words rounded-md border border-slate-200 bg-slate-50 p-3">{c.consentText}</div>
          <ul className="list-disc space-y-1 pl-5">
            <li>Yozuvlar {c.retentionDays} kun saqlanadi, keyin avtomatik o'chiriladi.</li>
            <li>Yozuvni faqat sizning kompaniyangizdagi HR va texnik rahbar ko'radi.</li>
            <li>Istalgan vaqtda intervyuni to'xtatishingiz va HR bilan bog'lanishingiz mumkin.</li>
            <li>Ovozli suhbat: savollar ovoz bilan o'qiladi, javobni ovoz bilan yoki yozib berasiz. Ovoz matnga aylantirilgach tahrirlab tasdiqlaysiz.</li>
          </ul>
          <label className="flex items-start gap-2">
            <input type="checkbox" className="mt-1" checked={consent} onChange={(e) => setConsent(e.target.checked)} />
            <span>Yuqoridagi shartlarni o'qidim va video yozuv hamda AI tekshiruviga roziman.</span>
          </label>
          {cameraOk ? (
            <p role="status" className="text-emerald-700">Kamera va mikrofon tayyor.</p>
          ) : (
            <>
              <p className="text-red-800">Kamera majburiy: ruxsat bermasangiz, intervyuni boshlab bo'lmaydi.</p>
              <CameraAccess onStream={onStream} />
            </>
          )}
          <Button onClick={onStart} disabled={busy || !consent || !cameraOk}>Intervyuni boshlash</Button>
        </div>
      )}
    </Card>
  );
}

function AnswerForm({
  interviewId,
  stream,
  question,
  busy,
  onSubmit,
}: {
  interviewId: string;
  stream: MediaStream | null;
  question: Question;
  busy: boolean;
  onSubmit: (content: string, format: "TEXT" | "CODE", language: string) => void;
}) {
  const [format, setFormat] = useState<"TEXT" | "CODE">(question.type === "PROGRAMMING" || question.type === "ALGORITHMS" ? "CODE" : "TEXT");
  const [language, setLanguage] = useState("typescript");
  const [content, setContent] = useState("");
  return (
    <Card title={`Savol ${question.position}`}>
      <div className="mb-2 flex flex-wrap gap-2 text-xs">
        {question.type && <Badge>{SECTION[question.type] ?? question.type}</Badge>}
        {question.source === "BANK" && <Badge tone="yellow">Zaxira bankdan (AI emas)</Badge>}
      </div>
      <p className="mb-4 whitespace-pre-wrap break-words">{question.prompt}</p>
      <VoicePanel interviewId={interviewId} stream={stream} question={question} onTranscript={(t) => setContent((c) => (c.trim() ? `${c.trimEnd()}\n${t}` : t))} />
      <form
        className="space-y-3"
        onSubmit={(e) => {
          e.preventDefault();
          if (content.trim()) onSubmit(content, format, language);
        }}
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Javob turi">
            <Select value={format} onChange={(e) => setFormat(e.target.value as "TEXT" | "CODE")}>
              <option value="TEXT">Matn</option>
              <option value="CODE">Kod</option>
            </Select>
          </Field>
          {format === "CODE" && (
            <Field label="Dasturlash tili">
              <Select value={language} onChange={(e) => setLanguage(e.target.value)}>
                {["typescript", "javascript", "python", "java", "csharp", "go", "sql"].map((l) => <option key={l}>{l}</option>)}
              </Select>
            </Field>
          )}
        </div>
        <Field label="Javobingiz">
          <Textarea
            rows={format === "CODE" ? 14 : 8}
            spellCheck={format === "TEXT"}
            className={format === "CODE" ? "font-mono text-sm" : ""}
            value={content}
            onChange={(e) => setContent(e.target.value)}
            maxLength={20000}
          />
        </Field>
        <p className="text-xs text-slate-500">Kod faqat baholash uchun yuboriladi, server uni ishga tushirmaydi.</p>
        <Button type="submit" disabled={busy || !content.trim()}>{busy ? "Yuborilmoqda..." : "Javobni yuborish"}</Button>
      </form>
    </Card>
  );
}

type Speak = "pending" | "server" | "browser" | "none";

// Speaks the question and records a spoken answer. The transcript only fills the textarea; the candidate edits and submits it.
function VoicePanel({ interviewId, stream, question, onTranscript }: { interviewId: string; stream: MediaStream | null; question: Question; onTranscript: (t: string) => void }) {
  const [speak, setSpeak] = useState<Speak>("pending");
  const [recording, setRecording] = useState(false);
  const [working, setWorking] = useState(false);
  const [message, setMessage] = useState("");
  const [live, setLive] = useState(false);
  const audio = useRef<HTMLAudioElement | null>(null);
  const rec = useRef<MediaRecorder | null>(null);
  const recognition = useRef<{ stop(): void } | null>(null);
  const SpeechRec = speechRecognitionCtor();
  const audioType = pickAudioType();

  const say = useCallback(async () => {
    setSpeak("pending");
    setSpeak(await speakQuestion(interviewId, question.id, question.prompt, audio));
  }, [interviewId, question.id, question.prompt]);

  useEffect(() => {
    void say();
    return () => {
      stopSpeaking(audio);
      recognition.current?.stop();
    };
  }, [say]);

  async function toggleRecord() {
    if (recording) {
      rec.current?.stop();
      return;
    }
    const tracks = stream?.getAudioTracks() ?? [];
    if (tracks.length === 0 || !audioType || typeof MediaRecorder === "undefined") {
      setMessage("Bu brauzerda ovozli javob yozish mavjud emas. Javobni yozib bering.");
      return;
    }
    stopSpeaking(audio);
    setMessage("");
    const chunks: Blob[] = [];
    const r = new MediaRecorder(new MediaStream(tracks), { mimeType: audioType });
    r.ondataavailable = (e) => e.data.size > 0 && chunks.push(e.data);
    r.onstop = async () => {
      setRecording(false);
      setWorking(true);
      try {
        const out = await api.postRaw<{ transcript: string }>(`/interviews/${interviewId}/voice/transcribe`, new Blob(chunks, { type: audioType }), audioType);
        if (out.transcript.trim()) {
          onTranscript(out.transcript.trim());
          setMessage("Ovoz matnga aylantirildi. Matnni tekshirib, kerak bo'lsa tahrirlang va yuboring.");
        } else setMessage("Ovozdan matn topilmadi. Qayta urinib ko'ring yoki javobni yozing.");
      } catch {
        setMessage(SpeechRec ? "Serverda ovozni matnga aylantirib bo'lmadi. Brauzer orqali jonli matnga aylantirishni yoqishingiz yoki javobni yozishingiz mumkin." : "Serverda ovozni matnga aylantirib bo'lmadi. Javobni yozib bering.");
      } finally {
        setWorking(false);
      }
    };
    rec.current = r;
    r.start();
    setRecording(true);
  }

  function toggleLive() {
    if (!SpeechRec) return;
    if (live) {
      recognition.current?.stop();
      return;
    }
    const sr = new SpeechRec();
    sr.lang = "uz-UZ";
    sr.continuous = true;
    sr.interimResults = false;
    sr.onresult = (e) => {
      const text = Array.from(e.results).filter((r) => r.isFinal).map((r) => r[0]?.transcript ?? "").join(" ").trim();
      if (text) onTranscript(text);
    };
    sr.onend = () => setLive(false);
    sr.onerror = () => setLive(false);
    recognition.current = sr;
    stopSpeaking(audio);
    sr.start();
    setLive(true);
  }

  return (
    <div className="mb-4 space-y-2 rounded-md border border-slate-200 bg-slate-50 p-3 text-sm">
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => void say()} disabled={recording}>Savolni qayta eshitish</Button>
        <Button variant={recording ? "danger" : "secondary"} onClick={toggleRecord} disabled={working}>
          {recording ? "To'xtatish va matnga aylantirish" : working ? "Matnga aylantirilmoqda..." : "Ovoz bilan javob berish"}
        </Button>
        {SpeechRec && message.includes("jonli") && (
          <Button variant="secondary" onClick={toggleLive}>{live ? "Jonli yozishni to'xtatish" : "Brauzer orqali jonli yozish"}</Button>
        )}
      </div>
      {speak === "browser" && <p className="text-slate-600">Savol brauzer ovozi bilan o'qildi (server ovozi mavjud emas).</p>}
      {speak === "none" && <p role="status" className="text-slate-600">Savolni ovozlashtirib bo'lmadi, savol faqat matn ko'rinishida. Bu brauzerda ovoz sintezi mavjud emas.</p>}
      {!SpeechRec && <p className="text-xs text-slate-500">Bu brauzerda jonli ovoz tanish (Web Speech API) yo'q. Ovozli javob serverda matnga aylantiriladi, matn yozish ham har doim mavjud.</p>}
      {recording && <p role="status" className="font-medium text-red-700">Ovoz yozilmoqda...</p>}
      {message && <p role="status">{message}</p>}
    </div>
  );
}
