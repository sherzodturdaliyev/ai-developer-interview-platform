import { useState, type FormEvent } from "react";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useAsync } from "../lib/useAsync";
import { LEVEL, VACANCY_STATUS } from "../lib/labels";
import { Badge, Button, Card, ErrorBox, Field, Input, Select, Spinner, Table, Textarea } from "../ui";

interface Vacancy {
  id: string;
  title: string;
  description: string | null;
  level: string;
  requiredTechnologies: string[];
  status: string;
}

export function Vacancies() {
  const { user } = useAuth();
  const canEdit = user?.role === "ADMIN" || user?.role === "HR_MANAGER";
  const { data, error, loading, reload } = useAsync(() => api.get<{ items: Vacancy[] }>("/vacancies"));
  const [f, setF] = useState({ title: "", description: "", level: "MIDDLE", technologies: "", status: "OPEN" });
  const [formError, setFormError] = useState<Error | null>(null);

  async function create(e: FormEvent) {
    e.preventDefault();
    setFormError(null);
    try {
      await api.post("/vacancies", {
        title: f.title,
        ...(f.description.trim() ? { description: f.description } : {}),
        level: f.level,
        status: f.status,
        requiredTechnologies: f.technologies.split(",").map((s) => s.trim()).filter(Boolean),
      });
      setF({ ...f, title: "", description: "", technologies: "" });
      await reload();
    } catch (err) {
      setFormError(err as Error);
    }
  }
  async function remove(id: string) {
    if (!window.confirm("Vakansiyani o'chirasizmi?")) return;
    try {
      await api.del(`/vacancies/${id}`);
      await reload();
    } catch (err) {
      setFormError(err as Error);
    }
  }

  return (
    <>
      <Card title="Vakansiyalar">
        {loading && <Spinner />}
        <ErrorBox error={error} onRetry={reload} />
        {data && (
          <Table
            head={["Nomi", "Daraja", "Texnologiyalar", "Holat", ""]}
            empty="Vakansiyalar yo'q"
            rows={data.items.map((v) => [
              <span key="t" className="break-words font-medium">{v.title}</span>,
              LEVEL[v.level],
              v.requiredTechnologies.join(", ") || "-",
              <Badge key="s" tone={v.status === "OPEN" ? "green" : "gray"}>{VACANCY_STATUS[v.status]}</Badge>,
              canEdit ? <button key="d" className="text-red-700 underline" onClick={() => remove(v.id)}>O'chirish</button> : null,
            ])}
          />
        )}
      </Card>
      {canEdit && (
        <Card title="Yangi vakansiya">
          <form onSubmit={create} className="space-y-3">
            <Field label="Nomi"><Input required minLength={2} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
            <Field label="Tavsif"><Textarea rows={3} value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Daraja">
                <Select value={f.level} onChange={(e) => setF({ ...f, level: e.target.value })}>
                  {Object.entries(LEVEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </Select>
              </Field>
              <Field label="Holat">
                <Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value })}>
                  {Object.entries(VACANCY_STATUS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </Select>
              </Field>
            </div>
            <Field label="Texnologiyalar (vergul bilan)"><Input value={f.technologies} onChange={(e) => setF({ ...f, technologies: e.target.value })} placeholder="TypeScript, Node.js, PostgreSQL" /></Field>
            <ErrorBox error={formError} />
            <Button type="submit">Qo'shish</Button>
          </form>
        </Card>
      )}
    </>
  );
}
