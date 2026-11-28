import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useAsync } from "../lib/useAsync";
import { INTERVIEW_STATUS, LEVEL, fmtDate } from "../lib/labels";
import { Badge, Card, ErrorBox, PlannedNote, Spinner } from "../ui";

interface Item {
  id: string;
  status: string;
  level: string;
  durationMinutes: number;
  maxQuestions: number;
  createdAt: string;
  completedAt: string | null;
  vacancy: { title: string } | null;
}

export function CandidateDashboard() {
  const { user } = useAuth();
  const { data, error, loading, reload } = useAsync(() => api.get<{ items: Item[] }>("/interviews"));
  return (
    <>
      <Card title="Profil">
        <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
          <div><dt className="text-slate-500">Ism</dt><dd className="break-words">{user?.fullName}</dd></div>
          <div><dt className="text-slate-500">Email</dt><dd className="break-all">{user?.email}</dd></div>
        </dl>
      </Card>
      <Card title="Intervyularim">
        {loading && <Spinner />}
        <ErrorBox error={error} onRetry={reload} />
        {data && data.items.length === 0 && <p className="text-sm text-slate-500">Hozircha sizga intervyu tayinlanmagan.</p>}
        <ul className="space-y-3">
          {data?.items.map((i) => (
            <li key={i.id} className="rounded-md border border-slate-200 p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="font-medium">{i.vacancy?.title ?? "Umumiy intervyu"}</p>
                <Badge tone={i.status === "COMPLETED" ? "green" : i.status === "IN_PROGRESS" ? "blue" : "gray"}>{INTERVIEW_STATUS[i.status] ?? i.status}</Badge>
              </div>
              <p className="text-sm text-slate-600">{LEVEL[i.level]} · {i.durationMinutes} daqiqa · {i.maxQuestions} tagacha savol</p>
              <p className="text-xs text-slate-500">Tayinlangan: {fmtDate(i.createdAt)}</p>
              <div className="mt-2 flex flex-wrap gap-3 text-sm">
                {(i.status === "ASSIGNED" || i.status === "IN_PROGRESS") && (
                  <Link className="rounded-md bg-indigo-600 px-3 py-1.5 font-medium text-white" to={`/interviews/${i.id}`}>
                    {i.status === "ASSIGNED" ? "Boshlash" : "Davom etish"}
                  </Link>
                )}
                {i.status === "COMPLETED" && <CandidateReportLink interviewId={i.id} />}
              </div>
            </li>
          ))}
        </ul>
      </Card>
      <PlannedNote>Ovozli va kamerali intervyu</PlannedNote>
    </>
  );
}

// The report opens only after both human reviews. Until then the API answers 403.
function CandidateReportLink({ interviewId }: { interviewId: string }) {
  const { data, error } = useAsync(() => api.get<{ report: { id: string } }>(`/interviews/${interviewId}/report`), [interviewId]);
  if (data) return <Link className="text-indigo-700 underline" to={`/reports/${data.report.id}`}>Hisobotni ko'rish</Link>;
  if (error) return <span className="text-slate-500">Hisobot inson ko'rigidan keyin ochiladi</span>;
  return null;
}
