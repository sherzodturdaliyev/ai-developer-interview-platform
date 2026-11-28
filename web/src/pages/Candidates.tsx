import { useState, type FormEvent } from "react";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useAsync } from "../lib/useAsync";
import { INTERVIEW_STATUS, fmtDate } from "../lib/labels";
import { Badge, Button, Card, ErrorBox, Field, Select, Spinner, Table } from "../ui";

interface Cand { id: string; fullName: string; email: string }
interface Tpl { id: string; name: string }
interface Row { id: string; status: string; createdAt: string; candidate: { id: string; fullName: string }; vacancy: { title: string } | null }

export function Candidates() {
  const { user } = useAuth();
  const canAssign = user?.role === "ADMIN" || user?.role === "HR_MANAGER";
  const c = useAsync(() => api.get<{ items: Cand[] }>("/users?role=CANDIDATE"));
  const t = useAsync(() => api.get<{ items: Tpl[] }>("/interview-templates"));
  const i = useAsync(() => api.get<{ items: Row[] }>("/interviews"));
  const [candidateId, setCandidateId] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [err, setErr] = useState<Error | null>(null);
  const [ok, setOk] = useState("");

  async function assign(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    setOk("");
    try {
      await api.post("/interviews", { candidateId, templateId });
      setOk("Intervyu tayinlandi.");
      await i.reload();
    } catch (x) {
      setErr(x as Error);
    }
  }

  return (
    <>
      <Card title="Nomzodlar">
        {c.loading && <Spinner />}
        <ErrorBox error={c.error} onRetry={c.reload} />
        {c.data && <Table head={["Ism", "Email"]} rows={c.data.items.map((x) => [x.fullName, <span key="e" className="break-all">{x.email}</span>])} empty="Nomzodlar yo'q" />}
      </Card>
      {canAssign && (
        <Card title="Intervyu tayinlash">
          <form onSubmit={assign} className="space-y-3">
            <Field label="Nomzod">
              <Select required value={candidateId} onChange={(e) => setCandidateId(e.target.value)}>
                <option value="">Tanlang</option>
                {c.data?.items.map((x) => <option key={x.id} value={x.id}>{x.fullName}</option>)}
              </Select>
            </Field>
            <Field label="Shablon">
              <Select required value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
                <option value="">Tanlang</option>
                {t.data?.items.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </Select>
            </Field>
            <ErrorBox error={err} />
            {ok && <p role="status" className="text-sm text-emerald-700">{ok}</p>}
            <Button type="submit">Tayinlash</Button>
          </form>
        </Card>
      )}
      <Card title="Intervyular">
        {i.data && (
          <Table
            head={["Nomzod", "Vakansiya", "Holat", "Sana"]}
            rows={i.data.items.map((x) => [x.candidate.fullName, x.vacancy?.title ?? "-", <Badge key="s">{INTERVIEW_STATUS[x.status] ?? x.status}</Badge>, fmtDate(x.createdAt)])}
          />
        )}
      </Card>
    </>
  );
}
