import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api, ApiError } from "../lib/api";
import { useAsync } from "../lib/useAsync";
import { SECTION } from "../lib/labels";
import { Badge, Button, Card, ErrorBox, Field, PlannedNote, Select, Spinner, Textarea } from "../ui";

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

  async function start() {
    setBusy(true);
    setActionError(null);
    try {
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
      await api.post(`/interviews/${id}/complete`);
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
        <div className="mt-2"><PlannedNote /></div>
      </Card>

      <ErrorBox error={actionError} />
      {actionError && (actionError.isAiNotConfigured || actionError.isAiUnavailable) && !question && (
        <Card>
          <p className="mb-2 text-sm">Zaxira savollar bankidan foydalanish mumkin. Bu savollar sun'iy intellekt tomonidan yaratilmagan, oldindan tayyorlangan savollardir.</p>
          <Button variant="secondary" disabled={busy} onClick={() => loadNext(true)}>Zaxira bankdan savol olish</Button>
        </Card>
      )}

      {interview.status === "ASSIGNED" && (
        <Card>
          <p className="mb-3 text-sm">Davomiyligi {interview.durationMinutes} daqiqa, ko'pi bilan {interview.maxQuestions} ta savol. Boshlaganingizdan keyin taymer to'xtamaydi.</p>
          <Button onClick={start} disabled={busy}>Intervyuni boshlash</Button>
        </Card>
      )}

      {question && interview.status === "IN_PROGRESS" && (
        <AnswerForm
          key={question.id}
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

function AnswerForm({
  question,
  busy,
  onSubmit,
}: {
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
