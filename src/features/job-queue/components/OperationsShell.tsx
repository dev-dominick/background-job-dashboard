"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import {
  Activity,
  AlertTriangle,
  BriefcaseBusiness,
  CalendarClock,
  LayoutDashboard,
  ListTree,
  ServerCog,
  ShieldCheck,
} from "lucide-react";

const NAV_ITEMS = [
  { href: "/overview", label: "Overview", icon: LayoutDashboard },
  { href: "/jobs", label: "Jobs", icon: BriefcaseBusiness },
  { href: "/workers", label: "Workers", icon: ServerCog },
  { href: "/dead-letter", label: "Dead Letter", icon: AlertTriangle },
  { href: "/events", label: "Execution Events", icon: ListTree },
  { href: "/health", label: "System Health", icon: ShieldCheck },
] as const;

export function OperationsShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [connection, setConnection] = useState<"connecting" | "connected" | "degraded">("connecting");

  useEffect(() => {
    let active = true;
    async function reconcile() {
      try {
        const response = await fetch("/api/readiness", { cache: "no-store" });
        if (active) setConnection(response.ok ? "connected" : "degraded");
      } catch {
        if (active) setConnection("degraded");
      }
    }
    void reconcile();
    const timer = setInterval(reconcile, 10_000);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, []);

  return (
    <div className="min-h-screen bg-[var(--background)] text-[var(--text-primary)]">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-60 border-r border-[var(--border-subtle)] bg-[#0b1018] lg:flex lg:flex-col">
        <div className="flex h-16 items-center gap-3 border-b border-[var(--border-subtle)] px-5">
          <div className="grid size-8 place-items-center rounded-md border border-blue-400/30 bg-blue-500/10">
            <Activity className="size-4 text-blue-400" />
          </div>
          <div>
            <p className="text-sm font-semibold">Job Control</p>
            <p className="text-[10px] uppercase tracking-[0.16em] text-[var(--text-muted)]">Operations</p>
          </div>
        </div>
        <nav aria-label="Primary navigation" className="flex-1 px-3 py-5">
          <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--text-muted)]">Workspace</p>
          <div className="space-y-1">
            {NAV_ITEMS.map((item) => {
              const active = pathname === item.href;
              const Icon = item.icon;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={`flex h-10 items-center gap-3 rounded-md px-3 text-sm ${
                    active
                      ? "border border-blue-400/20 bg-blue-500/10 text-blue-300"
                      : "text-[var(--text-secondary)] hover:bg-white/[0.04] hover:text-white"
                  }`}
                >
                  <Icon className="size-4" />
                  {item.label}
                </Link>
              );
            })}
          </div>
        </nav>
        <div className="border-t border-[var(--border-subtle)] p-4">
          <div className="flex items-center gap-2 text-xs text-[var(--text-secondary)]">
            <CalendarClock className="size-3.5" />
            PostgreSQL queue
          </div>
        </div>
      </aside>

      <header className="fixed inset-x-0 top-0 z-20 flex h-16 items-center justify-between border-b border-[var(--border-subtle)] bg-[#0b1018]/95 px-4 lg:left-60 lg:px-6">
        <div className="lg:hidden">
          <p className="text-sm font-semibold">Job Control</p>
        </div>
        <div className="hidden items-center gap-2 lg:flex">
          <span className="text-xs text-[var(--text-muted)]">Environment</span>
          <span className="rounded border border-[var(--border-subtle)] px-2 py-1 text-[10px] font-semibold uppercase text-[var(--text-secondary)]">Local</span>
        </div>
        <div className="flex items-center gap-2">
          <span className={`status-pill ${connection === "connected" ? "text-emerald-300" : connection === "degraded" ? "text-amber-300" : "text-slate-400"}`}>
            <span className={`size-1.5 rounded-full ${connection === "connected" ? "bg-emerald-400" : connection === "degraded" ? "bg-amber-400" : "bg-slate-500"}`} />
            {connection === "connected" ? "Healthy" : connection === "degraded" ? "Degraded" : "Connecting"}
          </span>
          <span className="status-pill hidden sm:inline-flex">
            <span className="size-1.5 rounded-full bg-blue-400" />
            {connection === "connected" ? "Connected" : "Reconnecting"}
          </span>
        </div>
      </header>

      <nav aria-label="Mobile navigation" className="fixed inset-x-0 bottom-0 z-40 grid h-16 grid-cols-6 border-t border-[var(--border-subtle)] bg-[#0b1018] lg:hidden">
        {NAV_ITEMS.map((item) => {
          const active = pathname === item.href;
          const Icon = item.icon;
          return (
            <Link key={item.href} href={item.href} aria-label={item.label} aria-current={active ? "page" : undefined} className={`grid place-items-center ${active ? "text-blue-300" : "text-[var(--text-muted)]"}`}>
              <Icon className="size-5" />
            </Link>
          );
        })}
      </nav>

      <main className="pb-20 pt-16 lg:ml-60 lg:pb-0">
        {children}
      </main>
    </div>
  );
}
