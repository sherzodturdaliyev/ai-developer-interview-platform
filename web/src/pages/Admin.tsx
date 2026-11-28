import { useState, type FormEvent } from "react";
import { api, type Role } from "../lib/api";
import { useAuth } from "../lib/auth";
import { useAsync } from "../lib/useAsync";
import { ROLE_LABEL } from "../lib/labels";
import { Button, Card, ErrorBox, Field, Input, Select, Spinner } from "../ui";

interface Member { id: string; role: Role; user: { id: string; email: string; fullName: string } }
interface Company { company: { name: string; slug: string; dataRetentionDays: number | null } }

export function Admin() {
  const { user } = useAuth();
  const co = useAsync(() => api.get<Company>("/companies/me"));
  const m = useAsync(() => api.get<{ items: Member[] }>("/memberships"));
  const [err, setErr] = useState<Error | null>(null);
  const [f, setF] = useState({ fullName: "", email: "", password: "", role: "HR_MANAGER" });
  const [ok, setOk] = useState("");

  async function changeRole(id: string, role: string) {
    setErr(null);
    try {
      await api.patch(`/memberships/${id}`, { role });
      await m.reload();
    } catch (x) {
      setErr(x as Error);
    }
  }
  async function remove(id: string) {
    if (!window.confirm("A'zolikni olib tashlaysizmi?")) return;
    setErr(null);
    try {
      await api.del(`/memberships/${id}`);
      await m.reload();
    } catch (x) {
      setErr(x as Error);
    }
  }
  async function create(e: FormEvent) {
    e.preventDefault();
    setErr(null);
    setOk("");
    try {
      await api.post("/users", f);
      setOk("Foydalanuvchi yaratildi.");
      setF({ ...f, fullName: "", email: "", password: "" });
      await m.reload();
    } catch (x) {
      setErr(x as Error);
    }
  }

  return (
    <>
      <Card title="Kompaniya">
        {co.data && (
          <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-3">
            <div><dt className="text-slate-500">Nomi</dt><dd>{co.data.company.name}</dd></div>
            <div><dt className="text-slate-500">Kod</dt><dd>{co.data.company.slug}</dd></div>
            <div><dt className="text-slate-500">Ma'lumotni saqlash (kun)</dt><dd>{co.data.company.dataRetentionDays ?? "-"}</dd></div>
          </dl>
        )}
        <ErrorBox error={co.error} />
      </Card>
      <Card title="A'zolar va rollar">
        {m.loading && <Spinner />}
        <ErrorBox error={m.error} onRetry={m.reload} />
        <ErrorBox error={err} />
        <ul className="space-y-3">
          {m.data?.items.map((x) => (
            <li key={x.id} className="rounded-md border border-slate-200 p-3 text-sm">
              <p className="font-medium break-words">{x.user.fullName}</p>
              <p className="break-all text-slate-500">{x.user.email}</p>
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <Select aria-label={`Rol: ${x.user.fullName}`} value={x.role} disabled={x.user.id === user?.id} onChange={(e) => changeRole(x.id, e.target.value)}>
                  {Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                </Select>
                {x.user.id !== user?.id && <Button variant="danger" onClick={() => remove(x.id)}>Olib tashlash</Button>}
              </div>
            </li>
          ))}
        </ul>
      </Card>
      <Card title="Yangi foydalanuvchi">
        <form onSubmit={create} className="space-y-3">
          <Field label="To'liq ism"><Input required minLength={2} value={f.fullName} onChange={(e) => setF({ ...f, fullName: e.target.value })} /></Field>
          <Field label="Email"><Input type="email" required value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
          <Field label="Parol (kamida 8 belgi, harf va raqam)"><Input type="password" required minLength={8} value={f.password} onChange={(e) => setF({ ...f, password: e.target.value })} /></Field>
          <Field label="Rol">
            <Select value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })}>
              {Object.entries(ROLE_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </Select>
          </Field>
          {ok && <p role="status" className="text-sm text-emerald-700">{ok}</p>}
          <Button type="submit">Yaratish</Button>
        </form>
      </Card>
    </>
  );
}
