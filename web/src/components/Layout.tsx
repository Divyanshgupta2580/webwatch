import { NavLink, Outlet } from "react-router";
import { useQuery } from "@tanstack/react-query";
import { Bell, Gauge, History, Moon, Settings, Store, Sun } from "lucide-react";
import { useEffect, useState } from "react";
import { api, Stats } from "../lib/api";

function useTheme() {
  const [dark, setDark] = useState(() => {
    try {
      const saved = localStorage.getItem("ww-theme");
      if (saved) return saved === "dark";
    } catch {
      /* storage unavailable */
    }
    return window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
  });
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
    try {
      localStorage.setItem("ww-theme", dark ? "dark" : "light");
    } catch {
      /* ignore */
    }
  }, [dark]);
  return [dark, setDark] as const;
}

const NAV = [
  { to: "/", label: "Overview", icon: Gauge, end: true },
  { to: "/sites", label: "Sites", icon: Store },
  { to: "/changes", label: "Changes", icon: History },
  { to: "/notifications", label: "Notifications", icon: Bell },
  { to: "/settings", label: "Settings", icon: Settings },
];

function Logo() {
  return (
    <svg viewBox="0 0 32 32" className="h-7 w-7 shrink-0" aria-hidden>
      <path d="M4 6h14l10 10-12 12L4 16z" fill="var(--tag)" stroke="var(--ink)" strokeWidth="2.5" strokeLinejoin="round" />
      <circle cx="11" cy="12" r="2.5" fill="var(--ink)" />
    </svg>
  );
}

export function Layout() {
  const [dark, setDark] = useTheme();
  const { data: stats } = useQuery({ queryKey: ["stats"], queryFn: () => api.get<Stats>("/api/stats"), refetchInterval: 30_000 });
  const link = ({ isActive }: { isActive: boolean }) =>
    `flex items-center gap-3 rounded-lg px-3 py-2 text-[0.95rem] font-medium ${
      isActive ? "bg-ink text-paper" : "text-muted hover:bg-sunken hover:text-ink"
    }`;

  return (
    <div className="min-h-screen md:grid md:grid-cols-[15rem_1fr]">
      <aside className="sticky top-0 z-20 border-b border-line bg-paper md:h-screen md:border-b-0 md:border-r">
        <div className="flex items-center gap-2.5 px-4 py-3 md:px-5 md:py-6">
          <Logo />
          <span className="text-xl font-extrabold tracking-tight" style={{ fontStretch: "118%" }}>
            WebWatch
          </span>
          <button
            className="ml-auto rounded-md p-2 text-muted hover:bg-sunken md:hidden"
            onClick={() => setDark(!dark)}
            aria-label={dark ? "Switch to light theme" : "Switch to dark theme"}
          >
            {dark ? <Sun size={18} /> : <Moon size={18} />}
          </button>
        </div>
        <nav className="flex gap-1 overflow-x-auto px-3 pb-3 md:flex-col md:px-3 md:pb-0">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end} className={link}>
              <Icon size={18} strokeWidth={2} />
              <span className="whitespace-nowrap">{label}</span>
              {to === "/changes" && !!stats?.unseen && (
                <span className="num ml-auto rounded-full bg-tag px-2 text-xs font-bold text-tag-ink">{stats.unseen}</span>
              )}
            </NavLink>
          ))}
        </nav>
        <div className="absolute bottom-5 left-5 hidden md:block">
          <button className="btn border-transparent bg-transparent text-muted" onClick={() => setDark(!dark)}>
            {dark ? <Sun size={16} /> : <Moon size={16} />}
            {dark ? "Light theme" : "Dark theme"}
          </button>
        </div>
      </aside>
      <main className="mx-auto w-full max-w-6xl px-4 py-6 md:px-8 md:py-10">
        <Outlet />
      </main>
    </div>
  );
}

export function PageHeader({ title, sub, actions }: { title: string; sub?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div className="min-w-0">
        <h1 className="text-3xl font-extrabold tracking-tight md:text-4xl" style={{ fontStretch: "112%" }}>
          {title}
        </h1>
        {sub && <p className="mt-1.5 max-w-prose text-muted">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}
