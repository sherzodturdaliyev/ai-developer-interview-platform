import { api } from "../lib/api";
import { useAsync } from "../lib/useAsync";
import { EVAL_STATUS, INTERVIEW_STATUS, fmtDate } from "../lib/labels";
import { Badge, Card, ErrorBox, Spinner, Table } from "../ui";
import { Stat, type AnalyticsData } from "./StaffDashboard";

interface InterviewRow {
  id: string;
  status: string;
  createdAt: string;
  completedAt: string | null;
  candidate: { fullName: string };
  vacancy: { title: string } | null;
}

export function Analytics() {
  const a = useAsync(() => api.get<AnalyticsData>("/analytics"));
  const h = useAsync(() => api.get<{ items: InterviewRow[] }>("/interviews"));
  return (
    <>
      <Card title="Tahlil">
        {a.loading && <Spinner />}
        <ErrorBox error={a.error} onRetry={a.reload} />
        {a.data && (
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="O'rtacha ball (10 dan)" value={a.data.reports.averageOverallScore?.toFixed(1) ?? "-"} />
            <Stat label="Hisobotlar" value={a.data.reports.total} />
            {Object.entries(a.data.evaluationsByStatus).map(([k, v]) => <Stat key={k} label={`Baholash: ${EVAL_STATUS[k] ?? k}`} value={v} />)}
          </div>
        )}
      </Card>
      <Card title="Intervyu tarixi">
        {h.loading && <Spinner />}
        <ErrorBox error={h.error} onRetry={h.reload} />
        {h.data && (
          <Table
            head={["Nomzod", "Vakansiya", "Holat", "Tayinlangan", "Yakunlangan"]}
            rows={h.data.items.map((i) => [i.candidate.fullName, i.vacancy?.title ?? "-", <Badge key="s">{INTERVIEW_STATUS[i.status] ?? i.status}</Badge>, fmtDate(i.createdAt), fmtDate(i.completedAt)])}
          />
        )}
      </Card>
    </>
  );
}
