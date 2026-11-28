import { useEffect, useRef, useState } from "react";
import { api, type ApiError } from "../lib/api";
import { PROCTORING_TYPE, REVIEW_STATE } from "../lib/labels";
import { Badge, Button, Card, ErrorBox } from "../ui";

interface Ev {
  id: string;
  type: string;
  offsetSec: number;
  confidence: number | null;
  note: string | null;
  hasSnapshot: boolean;
  reviewState: string;
}

const fmtOffset = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

function Thumb({ eventId }: { eventId: string }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    let url = "";
    let alive = true;
    api.blob(`/proctoring/events/${eventId}/snapshot`).then((b) => {
      if (!alive) return;
      url = URL.createObjectURL(b);
      setSrc(url);
    }).catch(() => undefined);
    return () => {
      alive = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [eventId]);
  return src ? <img src={src} alt="Belgilangan kadr" className="h-16 w-28 rounded object-cover" /> : null;
}

export function ProctoringReview({ interviewId }: { interviewId: string }) {
  const [events, setEvents] = useState<Ev[] | null>(null);
  const [hasVideo, setHasVideo] = useState<boolean | null>(null);
  const [videoUrl, setVideoUrl] = useState("");
  const [videoError, setVideoError] = useState<Error | null>(null);
  const [loadingVideo, setLoadingVideo] = useState(false);
  const [error, setError] = useState<ApiError | Error | null>(null);
  const video = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    api.get<{ items: Ev[] }>(`/interviews/${interviewId}/proctoring/events`).then((r) => setEvents(r.items)).catch((e) => setError(e as Error));
    api.get<{ recording: { status: string; sizeBytes: number } | null }>(`/interviews/${interviewId}/recording`)
      .then((r) => setHasVideo(!!r.recording && r.recording.status !== "PURGED" && r.recording.sizeBytes > 0))
      .catch(() => setHasVideo(false));
  }, [interviewId]);
  useEffect(() => () => { if (videoUrl) URL.revokeObjectURL(videoUrl); }, [videoUrl]);

  async function loadVideo() {
    setLoadingVideo(true);
    setVideoError(null);
    try {
      setVideoUrl(URL.createObjectURL(await api.blob(`/interviews/${interviewId}/recording/stream`)));
    } catch (e) {
      setVideoError(e as Error);
    } finally {
      setLoadingVideo(false);
    }
  }
  async function review(ev: Ev, state: "DISMISSED" | "CONFIRMED") {
    setError(null);
    try {
      await api.patch(`/proctoring/events/${ev.id}`, { state });
      setEvents((list) => list?.map((x) => (x.id === ev.id ? { ...x, reviewState: state } : x)) ?? null);
    } catch (e) {
      setError(e as Error);
    }
  }
  function seek(sec: number) {
    if (video.current) {
      video.current.currentTime = sec;
      void video.current.play?.()?.catch?.(() => undefined);
    }
  }

  return (
    <Card title="Video yozuv va AI belgilari">
      <p className="mb-3 rounded-md border border-amber-300 bg-amber-50 p-2 text-sm text-amber-900">AI belgilari tavsiya xarakterida, qaror insonda.</p>
      <ErrorBox error={error} />
      {hasVideo === false && <p className="text-sm text-slate-500">Video yozuv mavjud emas.</p>}
      {hasVideo && !videoUrl && <Button variant="secondary" onClick={loadVideo} disabled={loadingVideo}>{loadingVideo ? "Yuklanmoqda..." : "Videoni yuklash"}</Button>}
      <ErrorBox error={videoError} />
      {videoUrl && <video ref={video} src={videoUrl} controls aria-label="Intervyu video yozuvi" className="mt-2 w-full max-w-2xl rounded bg-black" />}
      <h3 className="mt-4 text-sm font-semibold">Belgilar</h3>
      {events && events.length === 0 && <p className="text-sm text-slate-500">AI belgilari yo'q.</p>}
      <ul className="mt-2 space-y-2">
        {events?.map((ev) => (
          <li key={ev.id} className="flex flex-wrap items-center gap-3 rounded-md border border-slate-200 p-2 text-sm">
            {ev.hasSnapshot && <Thumb eventId={ev.id} />}
            <div className="min-w-0 flex-1">
              <p className="font-medium">{PROCTORING_TYPE[ev.type] ?? ev.type}</p>
              <p className="text-xs text-slate-600">
                Vaqt: {fmtOffset(ev.offsetSec)}
                {ev.confidence != null ? `, ishonch: ${Math.round(ev.confidence * 100)}%` : ""}
                {ev.note ? `. ${ev.note}` : ""}
              </p>
              <Badge tone={ev.reviewState === "CONFIRMED" ? "red" : ev.reviewState === "DISMISSED" ? "gray" : "yellow"}>{REVIEW_STATE[ev.reviewState] ?? ev.reviewState}</Badge>
            </div>
            <div className="flex gap-2">
              {videoUrl && <Button variant="secondary" onClick={() => seek(ev.offsetSec)}>Videoda ko'rish</Button>}
              <Button variant="secondary" onClick={() => review(ev, "DISMISSED")} disabled={ev.reviewState === "DISMISSED"}>Rad etish</Button>
              <Button variant="danger" onClick={() => review(ev, "CONFIRMED")} disabled={ev.reviewState === "CONFIRMED"}>Tasdiqlash</Button>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
