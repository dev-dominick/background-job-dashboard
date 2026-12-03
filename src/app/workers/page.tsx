"use client";

import { useEffect, useState } from "react";
import { OperationsShell } from "@/features/job-queue/components/OperationsShell";

type Worker = { id: string; name: string; status: string; concurrency: number; lastHeartbeatAt: string | null; activeExecutions: number; completedCount: number; failedCount: number };

export default function WorkersPage() {
  const [workers, setWorkers] = useState<Worker[]>([]);
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const response = await fetch("/api/projects/job-queue/workers", { cache: "no-store" });
        if (!response.ok) throw new Error();
        setWorkers((await response.json()).workers);
        if (active) setError(false);
      } catch {
        if (active) setError(true);
      }
    }
    void load();
    const timer = setInterval(load, 5_000);
    return () => { active = false; clearInterval(timer); };
  }, []);

  return (
    <OperationsShell>
      <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8">
        <p className="eyebrow">Process runtime</p>
        <h1 className="mt-2 text-2xl font-semibold">Workers</h1>
        {error && <div role="alert" className="mt-5 rounded-md border border-amber-400/20 bg-amber-400/10 px-4 py-3 text-sm text-amber-200">Worker data is stale.</div>}
        {workers.length === 0 ? (
          <div className="mt-6 rounded-lg border border-dashed border-[var(--border-default)] px-5 py-10 text-sm text-[var(--text-muted)]">No standalone workers have registered.</div>
        ) : (
          <div className="mt-6 grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {workers.map((worker) => (
              <article key={worker.id} className="rounded-lg border border-[var(--border-subtle)] bg-[#0f1723] p-5">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="truncate text-sm font-semibold">{worker.name}</h2>
                  <span className="rounded border border-[var(--border-subtle)] px-2 py-1 text-[10px] uppercase text-[var(--text-secondary)]">{worker.status}</span>
                </div>
                <dl className="mt-5 grid grid-cols-2 gap-4 text-xs">
                  <div><dt className="text-[var(--text-muted)]">Concurrency</dt><dd className="mt-1 text-base font-semibold">{worker.concurrency}</dd></div>
                  <div><dt className="text-[var(--text-muted)]">Active jobs</dt><dd className="mt-1 text-base font-semibold">{worker.activeExecutions}</dd></div>
                  <div><dt className="text-[var(--text-muted)]">Completed</dt><dd className="mt-1 text-base font-semibold text-emerald-300">{worker.completedCount}</dd></div>
                  <div><dt className="text-[var(--text-muted)]">Failed</dt><dd className="mt-1 text-base font-semibold text-red-300">{worker.failedCount}</dd></div>
                </dl>
                <p className="mt-4 border-t border-[var(--border-subtle)] pt-3 text-xs text-[var(--text-muted)]">
                  Heartbeat {worker.lastHeartbeatAt ? new Date(worker.lastHeartbeatAt).toLocaleTimeString() : "never"}
                </p>
              </article>
            ))}
          </div>
        )}
      </div>
    </OperationsShell>
  );
}
