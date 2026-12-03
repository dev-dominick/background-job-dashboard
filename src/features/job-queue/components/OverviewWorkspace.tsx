"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, ArrowRight, CheckCircle2, Clock3, Play, ServerCog } from "lucide-react";

type Metrics = {
  queueDepth: number;
  running: number;
  completed: number;
  failed: number;
  dead: number;
  cancelled: number;
  activeWindow: string;
  throughputLastHour: number;
  retryEvents24h: number;
  averageQueueWaitMs: number;
  averageExecutionMs: number;
};

export function OverviewWorkspace() {
  const router = useRouter();
  const [metrics, setMetrics] = useState<Metrics | null>(null);
  const [workers, setWorkers] = useState<Array<{ id: string; name: string; status: string; completedCount: number; failedCount: number; activeExecutions: number }>>([]);
  const [events, setEvents] = useState<Array<{ id: string; eventType: string; createdAt: string; message: string | null }>>([]);
  const [error, setError] = useState(false);
  const [demoRunning, setDemoRunning] = useState(false);

  async function load() {
    try {
      const [metricsResponse, workersResponse, eventsResponse] = await Promise.all([
        fetch("/api/projects/job-queue/metrics", { cache: "no-store" }),
        fetch("/api/projects/job-queue/workers", { cache: "no-store" }),
        fetch("/api/projects/job-queue/events?limit=8", { cache: "no-store" }),
      ]);
      if (!metricsResponse.ok || !workersResponse.ok || !eventsResponse.ok) throw new Error("reload");
      setMetrics(await metricsResponse.json());
      setWorkers((await workersResponse.json()).workers);
      setEvents((await eventsResponse.json()).events);
      setError(false);
    } catch {
      setError(true);
    }
  }

  useEffect(() => {
    const initial = window.setTimeout(() => void load(), 0);
    const timer = setInterval(load, 5_000);
    return () => {
      clearTimeout(initial);
      clearInterval(timer);
    };
  }, []);

  async function runDemo() {
    setDemoRunning(true);
    try {
      await fetch("/api/projects/job-queue/demo", { method: "POST" });
      await load();
    } finally {
      setDemoRunning(false);
    }
  }

  const cards = [
    { label: "Queued", value: metrics?.queueDepth, icon: Clock3, tone: "text-amber-300" },
    { label: "Running", value: metrics?.running, icon: Play, tone: "text-blue-300" },
    { label: "Completed", value: metrics?.completed, icon: CheckCircle2, tone: "text-emerald-300" },
    { label: "Failed", value: metrics?.failed, icon: AlertTriangle, tone: "text-red-300" },
  ];

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="eyebrow">Live operations</p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight">Overview</h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">PostgreSQL-backed background execution</p>
        </div>
        <button onClick={() => void runDemo()} disabled={demoRunning} className="inline-flex h-10 items-center gap-2 rounded-md bg-blue-500 px-4 text-sm font-semibold text-white hover:bg-blue-400 disabled:opacity-60">
          <Play className="size-4" fill="currentColor" />
          {demoRunning ? "Starting demo…" : "Run Demo Workload"}
        </button>
      </div>

      {error && (
        <div role="alert" className="mb-5 rounded-md border border-amber-400/20 bg-amber-400/10 px-4 py-3 text-sm text-amber-200">
          Operational data is temporarily stale. Reconciliation will retry automatically.
        </div>
      )}

      <section aria-label="Queue status" className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-[var(--border-subtle)] bg-[var(--border-subtle)] md:grid-cols-4">
        {cards.map((card) => {
          const Icon = card.icon;
          return (
            <article key={card.label} className="bg-[#0f1723] p-4 sm:p-5">
              <div className="flex items-center justify-between">
                <p className="text-xs text-[var(--text-muted)]">{card.label}</p>
                <Icon className={`size-4 ${card.tone}`} />
              </div>
              <p className="mt-3 text-3xl font-semibold tabular-nums">{metrics ? card.value : "—"}</p>
            </article>
          );
        })}
      </section>

      <section className="mt-5 grid gap-5 xl:grid-cols-[1.3fr_0.7fr]" aria-label="Operational metrics">
        <div className="rounded-lg border border-[var(--border-subtle)] bg-[#0f1723]">
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-4">
            <h2 className="text-sm font-semibold">Execution throughput</h2>
            <span className="text-xs text-[var(--text-muted)]">Last hour</span>
          </div>
          <div className="grid grid-cols-2 gap-px bg-[var(--border-subtle)] sm:grid-cols-4">
            <Metric label="Completed" value={metrics ? String(metrics.throughputLastHour) : "—"} />
            <Metric label="Retries" value={metrics ? String(metrics.retryEvents24h) : "—"} />
            <Metric label="Queue wait" value={metrics ? `${metrics.averageQueueWaitMs} ms` : "—"} />
            <Metric label="Execution" value={metrics ? `${metrics.averageExecutionMs} ms` : "—"} />
          </div>
        </div>

        <div className="rounded-lg border border-[var(--border-subtle)] bg-[#0f1723]">
          <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-4">
            <h2 className="text-sm font-semibold">Workers</h2>
            <span className="text-xs text-[var(--text-muted)]">{workers.filter((worker) => worker.status !== "stopped").length} active</span>
          </div>
          <div className="divide-y divide-[var(--border-subtle)]">
            {workers.length === 0 ? (
              <p className="px-5 py-8 text-sm text-[var(--text-muted)]">No workers reporting.</p>
            ) : workers.slice(0, 4).map((worker) => (
              <button key={worker.id} onClick={() => router.push("/workers")} className="flex w-full items-center justify-between px-5 py-3 text-left hover:bg-white/[0.03]">
                <div>
                  <p className="text-sm">{worker.name}</p>
                  <p className="mt-1 text-xs text-[var(--text-muted)]">{worker.completedCount} completed · {worker.failedCount} failed</p>
                </div>
                <ServerCog className="size-4 text-[var(--text-muted)]" />
              </button>
            ))}
          </div>
        </div>
      </section>

      <section className="mt-5 rounded-lg border border-[var(--border-subtle)] bg-[#0f1723]" aria-label="Recent execution events">
        <div className="flex items-center justify-between border-b border-[var(--border-subtle)] px-5 py-4">
          <h2 className="text-sm font-semibold">Recent execution events</h2>
          <button onClick={() => router.push("/events")} className="inline-flex items-center gap-1 text-xs text-blue-300 hover:text-blue-200">View events <ArrowRight className="size-3" /></button>
        </div>
        {events.length === 0 ? (
          <p className="px-5 py-8 text-sm text-[var(--text-muted)]">No persisted execution events.</p>
        ) : (
          <div className="divide-y divide-[var(--border-subtle)]">
            {events.map((event) => (
              <div key={event.id} className="grid gap-2 px-5 py-3 sm:grid-cols-[180px_1fr]">
                <p className="font-mono text-xs text-blue-300">{event.eventType}</p>
                <p className="truncate text-xs text-[var(--text-secondary)]">{event.message || new Date(event.createdAt).toLocaleString()}</p>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-[#0f1723] p-4">
      <p className="text-xs text-[var(--text-muted)]">{label}</p>
      <p className="mt-2 text-lg font-semibold tabular-nums">{value}</p>
    </div>
  );
}
