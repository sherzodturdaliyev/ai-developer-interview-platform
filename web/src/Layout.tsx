import { useState, type ReactNode } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { useAuth } from "./lib/auth";
import { ROLE_LABEL } from "./lib/labels";
import type { Role } from "./lib/api";

const NAV: { to: string; label: string; roles: Role[] }[] = [
  { to: "/dashboard", label: "Intervyularim", roles: ["CANDIDATE"] },
  { to: "/staff", label: "Boshqaruv paneli", roles: ["ADMIN", "HR_MANAGER", "TECH_LEAD"] },
  { to: "/vacancies", label: "Vakansiyalar", roles: ["ADMIN", "HR_MANAGER", "TECH_LEAD"] },
  { to: "/candidates", label: "Nomzodlar", roles: ["ADMIN", "HR_MANAGER", "TECH_LEAD"] },
  { to: "/templates", label: "Intervyu sozlamalari", roles: ["ADMIN", "HR_MANAGER", "TECH_LEAD"] },
  { to: "/reports", label: "Hisobotlar", roles: ["ADMIN", "HR_MANAGER", "TECH_LEAD"] },
  { to: "/analytics", label: "Tahlil", roles: ["ADMIN", "HR_MANAGER", "TECH_LEAD"] },
  { to: "/audit", label: "Audit jurnali", roles: ["ADMIN", "HR_MANAGER"] },
  { to: "/admin", label: "Sozlamalar", roles: ["ADMIN"] },
  { to: "/notifications", label: "Bildirishnomalar", roles: ["CANDIDATE", "ADMIN", "HR_MANAGER", "TECH_LEAD"] },
];

export function Layout({ children }: { children: ReactNode }) {
  const { user, logout } = useAuth();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  if (!user) return null;
  const links = NAV.filter((n) => n.roles.includes(user.role));
  return (
    <div className="min-h-screen">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-2 px-3 py-2">
          <Link to="/" className="truncate font-semibold text-indigo-700">AI Intervyu</Link>
          <button className="rounded-md border border-slate-300 px-3 py-1 text-sm md:hidden" aria-expanded={open} onClick={() => setOpen(!open)}>
            Menyu
          </button>
          <div className="hidden items-center gap-2 text-sm md:flex">
            <span className="truncate">{user.fullName} ({ROLE_LABEL[user.role]})</span>
            <button className="rounded-md border border-slate-300 px-3 py-1" onClick={async () => { await logout(); nav("/"); }}>Chiqish</button>
          </div>
        </div>
        <nav aria-label="Asosiy menyu" className={`${open ? "block" : "hidden"} border-t border-slate-100 md:block`}>
          <ul className="mx-auto flex max-w-6xl flex-col px-3 md:flex-row md:flex-wrap md:gap-1">
            {links.map((l) => (
              <li key={l.to}>
                <NavLink
                  to={l.to}
                  end
                  onClick={() => setOpen(false)}
                  className={({ isActive }) => `block px-2 py-2 text-sm ${isActive ? "font-semibold text-indigo-700" : "text-slate-600 hover:text-slate-900"}`}
                >
                  {l.label}
                </NavLink>
              </li>
            ))}
            <li className="md:hidden">
              <button className="px-2 py-2 text-sm text-red-700" onClick={async () => { await logout(); nav("/"); }}>
                Chiqish ({user.fullName})
              </button>
            </li>
          </ul>
        </nav>
      </header>
      <main className="mx-auto max-w-6xl space-y-4 px-3 py-4">{children}</main>
    </div>
  );
}
