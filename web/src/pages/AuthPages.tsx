import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { useAuth } from "../lib/auth";
import { homeFor } from "../App";
import { Button, Card, ErrorBox, Field, Input } from "../ui";

function Shell({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-md px-3 py-8">
      <Link to="/" className="mb-4 block text-center font-semibold text-indigo-700">AI Intervyu</Link>
      <Card title={title}>{children}</Card>
    </div>
  );
}

export function Login() {
  const { user, login } = useAuth();
  const nav = useNavigate();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<Error | null>(null);
  const [busy, setBusy] = useState(false);
  if (user) return <Navigate to={homeFor(user.role)} replace />;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      nav(homeFor((await login(email, password)).role));
    } catch (err) {
      setError(err as Error);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Shell title="Kirish">
      <form onSubmit={submit} className="space-y-3">
        <Field label="Email"><Input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} /></Field>
        <Field label="Parol"><Input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} /></Field>
        <ErrorBox error={error} />
        <Button type="submit" disabled={busy} className="w-full">{busy ? "Kirilmoqda..." : "Kirish"}</Button>
        <p className="text-sm text-slate-600">Hisobingiz yo'qmi? <Link className="text-indigo-700 underline" to="/register">Ro'yxatdan o'tish</Link></p>
      </form>
    </Shell>
  );
}

export function Register() {
  const { user, register } = useAuth();
  const nav = useNavigate();
  const [f, setF] = useState({ fullName: "", email: "", password: "", companySlug: "" });
  const [error, setError] = useState<Error | null>(null);
  const [busy, setBusy] = useState(false);
  if (user) return <Navigate to={homeFor(user.role)} replace />;
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  async function submit(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await register({ fullName: f.fullName, email: f.email, password: f.password, ...(f.companySlug.trim() ? { companySlug: f.companySlug.trim() } : {}) });
      nav("/dashboard");
    } catch (err) {
      setError(err as Error);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Shell title="Nomzod sifatida ro'yxatdan o'tish">
      <form onSubmit={submit} className="space-y-3">
        <Field label="To'liq ism"><Input required minLength={2} value={f.fullName} onChange={set("fullName")} /></Field>
        <Field label="Email"><Input type="email" required value={f.email} onChange={set("email")} /></Field>
        <Field label="Parol (kamida 8 belgi, harf va raqam)"><Input type="password" required minLength={8} autoComplete="new-password" value={f.password} onChange={set("password")} /></Field>
        <Field label="Kompaniya kodi (ixtiyoriy)"><Input value={f.companySlug} onChange={set("companySlug")} placeholder="demo-company" /></Field>
        <ErrorBox error={error} />
        <Button type="submit" disabled={busy} className="w-full">{busy ? "Yuborilmoqda..." : "Ro'yxatdan o'tish"}</Button>
        <p className="text-sm text-slate-600">Hisobingiz bormi? <Link className="text-indigo-700 underline" to="/login">Kirish</Link></p>
      </form>
    </Shell>
  );
}
