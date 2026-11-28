import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes, TextareaHTMLAttributes } from "react";
import { ApiError } from "./lib/api";

const field = "w-full min-w-0 rounded-md border border-slate-300 bg-white px-3 py-2 text-base focus:border-indigo-500 focus:outline-none focus:ring-1 focus:ring-indigo-500";

export function Button({ variant = "primary", className = "", ...p }: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "danger" }) {
  const styles = {
    primary: "bg-indigo-600 text-white hover:bg-indigo-700",
    secondary: "border border-slate-300 bg-white text-slate-800 hover:bg-slate-100",
    danger: "bg-red-600 text-white hover:bg-red-700",
  }[variant];
  return <button className={`inline-flex min-h-10 items-center justify-center rounded-md px-4 py-2 text-sm font-medium disabled:opacity-50 ${styles} ${className}`} {...p} />;
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block text-sm font-medium text-slate-700">
      <span className="mb-1 block">{label}</span>
      {children}
    </label>
  );
}
export const Input = (p: InputHTMLAttributes<HTMLInputElement>) => <input className={field} {...p} />;
export const Select = (p: SelectHTMLAttributes<HTMLSelectElement>) => <select className={field} {...p} />;
export const Textarea = (p: TextareaHTMLAttributes<HTMLTextAreaElement>) => <textarea className={field} {...p} />;

export function Card({ title, children, actions }: { title?: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <section className="min-w-0 rounded-lg border border-slate-200 bg-white p-4 shadow-sm">
      {(title || actions) && (
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          {title && <h2 className="text-lg font-semibold">{title}</h2>}
          {actions}
        </div>
      )}
      {children}
    </section>
  );
}

const tones: Record<string, string> = {
  gray: "bg-slate-100 text-slate-700",
  green: "bg-emerald-100 text-emerald-800",
  yellow: "bg-amber-100 text-amber-800",
  red: "bg-red-100 text-red-800",
  blue: "bg-indigo-100 text-indigo-800",
};
export const Badge = ({ children, tone = "gray" }: { children: ReactNode; tone?: keyof typeof tones }) => (
  <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium ${tones[tone]}`}>{children}</span>
);

export const Spinner = () => <p role="status" className="py-6 text-center text-slate-500">Yuklanmoqda...</p>;

/** Maps API errors to Uzbek text. AI configuration problems get a dedicated, explicit message. */
export function ErrorBox({ error, onRetry }: { error: ApiError | Error | string | null; onRetry?: () => void }) {
  if (!error) return null;
  const e = error instanceof ApiError ? error : null;
  const msg = typeof error === "string" ? error : error.message;
  return (
    <div role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">
      {e?.isAiNotConfigured ? (
        <>
          <p className="font-semibold">AI kaliti sozlanmagan</p>
          <p>Administrator server muhitida GEMINI_API_KEY va DEEPSEEK_API_KEY qiymatlarini sozlashi kerak. Shundan keyin qayta urinib ko'ring.</p>
        </>
      ) : e?.isAiUnavailable ? (
        <>
          <p className="font-semibold">AI xizmati vaqtincha ishlamayapti</p>
          <p>Javobingiz saqlangan. Birozdan keyin qayta urinib ko'ring.</p>
        </>
      ) : (
        <p>{msg}</p>
      )}
      {onRetry && (
        <button className="mt-2 text-sm font-medium underline" onClick={onRetry}>
          Qayta urinish
        </button>
      )}
    </div>
  );
}

export const PlannedNote = ({ children = "Ovoz va kamera" }: { children?: string }) => (
  <p className="text-sm text-slate-500">
    {children}: <span className="font-medium">Rejalashtirilgan</span>
  </p>
);

export function Table({ head, rows, empty = "Ma'lumot yo'q" }: { head: string[]; rows: ReactNode[][]; empty?: string }) {
  if (rows.length === 0) return <p className="py-4 text-sm text-slate-500">{empty}</p>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead>
          <tr className="border-b border-slate-200 text-slate-500">
            {head.map((h) => (
              <th key={h} className="whitespace-nowrap px-2 py-2 font-medium">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-slate-100 align-top">
              {r.map((c, j) => (
                <td key={j} className="px-2 py-2">{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
