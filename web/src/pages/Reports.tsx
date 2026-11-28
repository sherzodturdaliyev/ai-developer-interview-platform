import { useState, type FormEvent } from "react";
import { Link, useParams } from "react-router-dom";
import { api, ApiError } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useAsync } from "../lib/useAsync";
import { DECISION, EVAL_STATUS, LEVEL, REPORT_STATUS, SECTION, fmtDate } from "../lib/labels";
import { ProctoringReview } from "../components/ProctoringReview";
import { Badge, Button, Card, ErrorBox, Field, Select, Spinner, Table, Textarea } from "../ui";

interface ReportRow {
  id: string;
  status: string;
  overallScore: number | null;
  createdAt: string;
  interview: { candidate: { fullName: string }; vacancy: { title: string } | null };
}

export function Reports() {
  const { data, error, loading, reload } = useAsync(() => api.get<{ items: ReportRow[] }>("/reports"));
  return (
    <Card title="Hisobotlar">
      {loading && <Spinner />}
      <ErrorBox error={error} onRetry={reload} />
      {data && (
        <Table
          head={["Nomzod", "Vakansiya", "Ball", "Holat", "Sana", ""]}
          empty="Hisobotlar yo'q"
          rows={data.items.map((r) => [
            r.interview.candidate.fullName,
            r.interview.vacancy?.title ?? "-",
            r.overallScore != null ? r.overallScore.toFixed(1) : "-",
            <Badge key="s" tone={r.status === "REVIEWED" ? "green" : "yellow"}>{REPORT_STATUS[r.status]}</Badge>,
            fmtDate(r.createdAt),
            <Link key="l" className="text-indigo-700 underline" to={`/reports/${r.id}`}>Ochish</Link>,
          ])}
        />
      )}
    </Card>
  );
}

interface Report {
  id: string;
  status: string;
  overallScore: number | null;
  sectionScores: { type: string; score: number | null; maxScore: number; explanation: string }[] | null;
  narrative: string | null;
  limitations: string[];
  provider: string | null;
  model: string | null;
  interview: { id: string; level: string; completedAt: string | null; vacancy: { title: string } | null; candidate: { fullName: string } };
  reviews: { id: string; type: string; decision: string; conclusion: string; reviewer: { fullName: string } }[];
}
interface Detail {
  questions: { id: string; position: number; prompt: string; answer: { id: string; content: string; format: string; evaluations: { id: string; status: string; score: number | null; maxScore: number | null; reasoning: string | null }[] } | null }[];
}

export function ReportDetail() {
  const { id = "" } = useParams();
  const { user } = useAuth();
  const staff = user?.role !== "CANDIDATE";
  const { data, error, loading, reload } = useAsync(() => api.get<{ report: Report; proctoring?: unknown }>(`/reports/${id}`), [id]);
  const detail = useAsync(async () => (staff && data ? api.get<Detail>(`/interviews/${data.report.interview.id}`) : null), [staff, data?.report.interview.id]);
  const [actionError, setActionError] = useState<ApiError | Error | null>(null);
  const [busy, setBusy] = useState(false);

  async function download() {
    setActionError(null);
    try {
      const blob = await api.blob(`/reports/${id}/export`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `hisobot-${id}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setActionError(e as Error);
    }
  }
  async function retry() {
    if (!data) return;
    setBusy(true);
    setActionError(null);
    try {
      await api.post(`/interviews/${data.report.interview.id}/evaluations/retry`);
      await reload();
      await detail.reload();
    } catch (e) {
      setActionError(e as Error);
    } finally {
      setBusy(false);
    }
  }

  if (loading) return <Spinner />;
  if (error) return <ErrorBox error={error} onRetry={reload} />;
  if (!data) return null;
  const r = data.report;
  const unfinished = detail.data?.questions.filter((q) => q.answer?.evaluations[0] && ["PENDING", "FAILED", "REQUIRES_REVIEW"].includes(q.answer.evaluations[0].status)).length ?? 0;
  const missingScore = r.overallScore == null;

  return (
    <>
      <Card
        title={`Hisobot: ${r.interview.candidate.fullName}`}
        actions={staff ? <Button variant="secondary" onClick={download}>PDF yuklab olish</Button> : undefined}
      >
        <div className="flex flex-wrap items-center gap-2 text-sm">
          <Badge tone={r.status === "REVIEWED" ? "green" : "yellow"}>{REPORT_STATUS[r.status]}</Badge>
          <span>{r.interview.vacancy?.title ?? "Umumiy"}</span>
          <span>{LEVEL[r.interview.level]}</span>
          <span className="text-slate-500">{fmtDate(r.interview.completedAt)}</span>
        </div>
        <p className="mt-3 text-3xl font-semibold">{r.overallScore != null ? `${r.overallScore.toFixed(1)} / 10` : "Ball yo'q"}</p>
        <p className="text-xs text-slate-500">AI bahosi faqat maslahat. Yakuniy qaror inson tomonidan qabul qilinadi.</p>
        {r.provider && <p className="text-xs text-slate-500">Provayder: {r.provider}{r.model ? ` (${r.model})` : ""}</p>}
        <ErrorBox error={actionError} />
      </Card>

      {staff && (missingScore || unfinished > 0) && (
        <Card title="AI baholash holati">
          <p className="mb-2 text-sm">
            {missingScore ? "Ball hisoblanmagan: baholash hali tugamagan yoki AI kaliti sozlanmagan bo'lishi mumkin. " : ""}
            {unfinished > 0 ? `${unfinished} ta javob baholanmagan yoki inson ko'rigini kutmoqda.` : ""}
          </p>
          <Button variant="secondary" onClick={retry} disabled={busy}>{busy ? "Qayta baholanmoqda..." : "Baholashni qayta urinish"}</Button>
        </Card>
      )}

      {r.narrative && <Card title="Xulosa (AI)"><p className="whitespace-pre-wrap break-words text-sm">{r.narrative}</p></Card>}

      {r.sectionScores && r.sectionScores.length > 0 && (
        <Card title="Bo'limlar bo'yicha ball">
          <Table
            head={["Bo'lim", "Ball", "Izoh"]}
            rows={r.sectionScores.map((s) => [SECTION[s.type] ?? s.type, s.score != null ? `${s.score} / ${s.maxScore}` : "Baholanmagan", s.explanation])}
          />
        </Card>
      )}

      {r.limitations.length > 0 && (
        <Card title="Cheklovlar">
          <ul className="list-disc space-y-1 pl-5 text-sm">{r.limitations.map((l, i) => <li key={i}>{l}</li>)}</ul>
        </Card>
      )}

      {staff && detail.data && (
        <Card title="Javoblar va baholar">
          <ul className="space-y-3">
            {detail.data.questions.map((q) => {
              const ev = q.answer?.evaluations[0];
              return (
                <li key={q.id} className="rounded-md border border-slate-200 p-3 text-sm">
                  <p className="font-medium break-words">{q.position}. {q.prompt}</p>
                  {q.answer ? (
                    <pre className="mt-2 max-w-full overflow-x-auto whitespace-pre-wrap break-words rounded bg-slate-100 p-2 text-xs">{q.answer.content}</pre>
                  ) : (
                    <p className="text-slate-500">Javob berilmagan</p>
                  )}
                  {ev && (
                    <p className="mt-1 text-slate-600">
                      {EVAL_STATUS[ev.status] ?? ev.status}
                      {ev.score != null && ev.maxScore != null ? `: ${ev.score} / ${ev.maxScore}` : ""}
                      {ev.reasoning ? `. ${ev.reasoning}` : ""}
                    </p>
                  )}
                </li>
              );
            })}
          </ul>
        </Card>
      )}

      {staff && data.proctoring !== undefined && <ProctoringReview interviewId={r.interview.id} />}

      <Card title="Inson xulosalari">
        {r.reviews.length === 0 && <p className="text-sm text-slate-500">Hozircha xulosa yo'q.</p>}
        <ul className="space-y-2">
          {r.reviews.map((v) => (
            <li key={v.id} className="rounded-md border border-slate-200 p-3 text-sm">
              <p className="font-medium">{v.type === "TECH_LEAD" ? "Texnik rahbar" : "HR"}: {v.reviewer.fullName}</p>
              <p><Badge tone={v.decision === "RECOMMEND" ? "green" : v.decision === "HOLD" ? "yellow" : "red"}>{DECISION[v.decision]}</Badge></p>
              <p className="mt-1 whitespace-pre-wrap break-words">{v.conclusion}</p>
            </li>
          ))}
        </ul>
      </Card>

      {(user?.role === "HR_MANAGER" || user?.role === "TECH_LEAD") && <ReviewForm reportId={id} role={user.role} onDone={reload} />}
    </>
  );
}

function ReviewForm({ reportId, role, onDone }: { reportId: string; role: string; onDone: () => void }) {
  const [decision, setDecision] = useState("RECOMMEND");
  const [conclusion, setConclusion] = useState("");
  const [err, setErr] = useState<Error | null>(null);
  const [ok, setOk] = useState("");
  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    setOk("");
    try {
      await api.post(`/reports/${reportId}/review`, { decision, conclusion });
      setOk("Xulosa saqlandi.");
      onDone();
    } catch (x) {
      setErr(x as Error);
    }
  }
  return (
    <Card title={role === "TECH_LEAD" ? "Texnik rahbar xulosasi" : "HR xulosasi"}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Qaror">
          <Select value={decision} onChange={(e) => setDecision(e.target.value)}>
            {Object.entries(DECISION).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </Select>
        </Field>
        <Field label="Xulosa (kamida 5 belgi)"><Textarea rows={4} required minLength={5} value={conclusion} onChange={(e) => setConclusion(e.target.value)} /></Field>
        <ErrorBox error={err} />
        {ok && <p role="status" className="text-sm text-emerald-700">{ok}</p>}
        <Button type="submit">Saqlash</Button>
      </form>
    </Card>
  );
}
