import type { ReactNode } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { Layout } from "./Layout";
import { useAuth } from "./lib/auth";
import type { Role } from "./lib/api";
import { Landing } from "./pages/Landing";
import { Login, Register } from "./pages/AuthPages";
import { CandidateDashboard } from "./pages/CandidateDashboard";
import { InterviewRoom } from "./pages/InterviewRoom";
import { StaffDashboard } from "./pages/StaffDashboard";
import { Vacancies } from "./pages/Vacancies";
import { Candidates } from "./pages/Candidates";
import { Templates } from "./pages/Templates";
import { Reports, ReportDetail } from "./pages/Reports";
import { Admin } from "./pages/Admin";
import { AuditLog } from "./pages/AuditLog";
import { Notifications } from "./pages/Notifications";
import { Analytics } from "./pages/Analytics";

export const homeFor = (role: Role) => (role === "CANDIDATE" ? "/dashboard" : "/staff");

function Guard({ roles, children }: { roles?: Role[]; children: ReactNode }) {
  const { user } = useAuth();
  if (!user) return <Navigate to="/login" replace />;
  if (roles && !roles.includes(user.role)) return <Navigate to={homeFor(user.role)} replace />;
  return <Layout>{children}</Layout>;
}

const STAFF: Role[] = ["ADMIN", "HR_MANAGER", "TECH_LEAD"];

export function App() {
  const { user } = useAuth();
  return (
    <Routes>
      <Route path="/" element={user ? <Navigate to={homeFor(user.role)} replace /> : <Landing />} />
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />

      <Route path="/dashboard" element={<Guard roles={["CANDIDATE"]}><CandidateDashboard /></Guard>} />
      <Route path="/interviews/:id" element={<Guard roles={["CANDIDATE"]}><InterviewRoom /></Guard>} />

      <Route path="/staff" element={<Guard roles={STAFF}><StaffDashboard /></Guard>} />
      <Route path="/vacancies" element={<Guard roles={STAFF}><Vacancies /></Guard>} />
      <Route path="/candidates" element={<Guard roles={STAFF}><Candidates /></Guard>} />
      <Route path="/templates" element={<Guard roles={STAFF}><Templates /></Guard>} />
      <Route path="/reports" element={<Guard roles={STAFF}><Reports /></Guard>} />
      <Route path="/analytics" element={<Guard roles={STAFF}><Analytics /></Guard>} />
      <Route path="/audit" element={<Guard roles={["ADMIN", "HR_MANAGER"]}><AuditLog /></Guard>} />
      <Route path="/admin" element={<Guard roles={["ADMIN"]}><Admin /></Guard>} />

      {/* Reports are shared: staff see all, candidates see their own after human review. */}
      <Route path="/reports/:id" element={<Guard><ReportDetail /></Guard>} />
      <Route path="/notifications" element={<Guard><Notifications /></Guard>} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
