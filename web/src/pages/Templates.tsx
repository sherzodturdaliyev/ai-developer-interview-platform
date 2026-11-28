import { useState, type FormEvent } from "react";
import { api } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useAsync } from "../lib/useAsync";
import { LEVEL, SECTION } from "../lib/labels";
import { Button, Card, ErrorBox, Field, Input, Select, Spinner, Table } from "../ui";

interface Template {
  id: string;
  name: string;
  level: string;
  durationMinutes: number;
  maxQuestions: number;
  sections: { type: string; topics: string[]; questionCount: number }[];
}
interface Vacancy { id: string; title: string }

export function Templates() {
  const { user } = useAuth();
  const canEdit = user?.role === "ADMIN" || user?.role === "HR_MANAGER";
  const t = useAsync(() => api.get<{ items: Template[] }>("/interview-templates"));
  const v = useAsync(() => api.get<{ items: Vacancy[] }>("/vacancies"));
  const [f, setF] = useState({ name: "", vacancyId: "", level: "MIDDLE", durationMinutes: 45, maxQuestions: 10 });
  const [secs, setSecs] = useState<Record<string, { on: boolean; count: number; topics: string }>>({
    PROGRAMMING: { on: true, count: 3, topics: "" },
    ALGORITHMS: { on: false, count: 2, topics: "" },
    DATABASE: { on: false, count: 2, topics: "" },
  });
  const [err, setErr] = useState<Error | null>(null);

  async function create(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    const sections = Object.entries(secs)
      .filter(([, s]) => s.on)
      .map(([type, s]) => ({ type, questionCount: s.count, topics: s.topics.split(",").map((x) => x.trim()).filter(Boolean) }));
    if (sections.length === 0) return setErr(new Error("Kamida bitta bo'lim tanlang"));
    try {
      await api.post("/interview-templates", { name: f.name, level: f.level, durationMinutes: f.durationMinutes, maxQuestions: f.maxQuestions, ...(f.vacancyId ? { vacancyId: f.vacancyId } : {}), sections });
      setF({ ...f, name: "" });
      await t.reload();
    } catch (x) {
      setErr(x as Error);
    }
  }
  const num = (k: "durationMinutes" | "maxQuestions") => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: Number(e.target.value) });

  return (
    <>
      <Card title="Intervyu sozlamalari (shablonlar)">
        {t.loading && <Spinner />}
        <ErrorBox error={t.error} onRetry={t.reload} />
        {t.data && (
          <Table
            head={["Nomi", "Daraja", "Vaqt", "Savollar", "Bo'limlar"]}
            rows={t.data.items.map((x) => [x.name, LEVEL[x.level], `${x.durationMinutes} daq.`, x.maxQuestions, x.sections.map((s) => `${SECTION[s.type]} (${s.questionCount})`).join(", ")])}
          />
        )}
      </Card>
      {canEdit && (
        <Card title="Yangi shablon">
          <form onSubmit={create} className="space-y-3">
            <Field label="Nomi"><Input required minLength={2} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Field label="Vakansiya">
                <Select value={f.vacancyId} onChange={(e) => setF({ ...f, vacancyId: e.target.value })}>
                  <option value="">Tanlanmagan</option>
                  {v.data?.items.map((x) => <option key={x.id} value={x.id}>{x.title}</option>)}
                </Select>
              </Field>
              <Field label="Daraja">
                <Select value={f.level} onChange={(e) => setF({ ...f, level: e.target.value })}>
                  {Object.entries(LEVEL).map(([k, x]) => <option key={k} value={k}>{x}</option>)}
                </Select>
              </Field>
              <Field label="Davomiyligi (daqiqa)"><Input type="number" min={5} max={240} value={f.durationMinutes} onChange={num("durationMinutes")} /></Field>
              <Field label="Savollar soni (ko'pi bilan)"><Input type="number" min={1} max={50} value={f.maxQuestions} onChange={num("maxQuestions")} /></Field>
            </div>
            <fieldset className="space-y-2">
              <legend className="text-sm font-medium">Bo'limlar</legend>
              {Object.entries(SECTION).map(([type, label]) => (
                <div key={type} className="rounded-md border border-slate-200 p-2">
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" checked={secs[type].on} onChange={(e) => setSecs({ ...secs, [type]: { ...secs[type], on: e.target.checked } })} />
                    {label}
                  </label>
                  {secs[type].on && (
                    <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <Field label="Savollar soni"><Input type="number" min={1} max={30} value={secs[type].count} onChange={(e) => setSecs({ ...secs, [type]: { ...secs[type], count: Number(e.target.value) } })} /></Field>
                      <Field label="Mavzular (vergul bilan)"><Input value={secs[type].topics} onChange={(e) => setSecs({ ...secs, [type]: { ...secs[type], topics: e.target.value } })} /></Field>
                    </div>
                  )}
                </div>
              ))}
            </fieldset>
            <ErrorBox error={err} />
            <Button type="submit">Saqlash</Button>
          </form>
        </Card>
      )}
    </>
  );
}
