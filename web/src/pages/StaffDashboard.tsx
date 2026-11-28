import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useAsync } from "../lib/useAsync";
import { INTERVIEW_STATUS, ROLE_LABEL } from "../lib/labels";
import { Card, ErrorBox, Spinner } from "../ui";

export interface AnalyticsData {
  interviewsByStatus: Record<string, number>;
  evaluationsByStatus: Record<string, number>;
  reports: { total: number; reviewed: number; averageOverallScore: number | null };
  vacancies: number;
  candidates: number;
}

export const Stat = ({ label, value }: { label: string; value: string | number }) => (
  <div className="rounded-md border border-slate-200 p-3">
    <p className="text-xs text-slate-500">{label}</p>
    <p className="text-2xl font-semibold">{value}</p>
  </div>
);

export function StaffDashboard() {
  const { user } = useAuth();
  const { data, error, loading, reload } = useAsync(() => api.get<AnalyticsData>("/analytics"));
  return (
    <>
      <Card title={`Xush kelibsiz, ${user?.fullName ?? ""}`}>
        <p className="text-sm text-slate-600">Rol: {user ? ROLE_LABEL[user.role] : ""}</p>
      </Card>
      {loading && <Spinner />}
      <ErrorBox error={error} onRetry={reload} />
      {data && (
        <Card title="Umumiy ko'rsatkichlar">
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Vakansiyalar" value={data.vacancies} />
            <Stat label="Nomzodlar" value={data.candidates} />
            <Stat label="Hisobotlar" value={data.reports.total} />
            <Stat label="Ko'rib chiqilgan" value={data.reports.reviewed} />
            {Object.entries(data.interviewsByStatus).map(([k, v]) => <Stat key={k} label={`Intervyu: ${INTERVIEW_STATUS[k] ?? k}`} value={v} />)}
          </div>
        </Card>
      )}
      <Card title="Tezkor havolalar">
        <div className="flex flex-wrap gap-3 text-sm">
          <Link className="text-indigo-700 underline" to="/reports">Hisobotlar</Link>
          <Link className="text-indigo-700 underline" to="/candidates">Intervyu tayinlash</Link>
          <Link className="text-indigo-700 underline" to="/vacancies">Vakansiyalar</Link>
        </div>
      </Card>
    </>
  );
}
