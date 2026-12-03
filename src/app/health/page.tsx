"use client";

import { useEffect, useState } from "react";
import { OperationsShell } from "@/features/job-queue/components/OperationsShell";

export default function HealthPage() {
  const [health, setHealth] = useState<Record<string, unknown> | null>(null);
  useEffect(() => {
    let active = true;
    async function load() {
      const response = await fetch("/api/readiness", { cache: "no-store" });
      if (active) setHealth(await response.json());
    }
    void load();
    const timer = setInterval(load, 10_000);
    return () => { active = false; clearInterval(timer); };
  }, []);
  return (
    <OperationsShell>
      <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8">
        <p className="eyebrow">Runtime readiness</p>
        <h1 className="mt-2 text-2xl font-semibold">System Health</h1>
        {!health ? (
          <p className="mt-6 text-sm text-[var(--text-muted)]">Loading readiness checks…</p>
        ) : (
          <div className="mt-6 grid gap-4 md:grid-cols-2">
            {[
              ["Database", health.database],
              ["Jobs schema", health.jobsSchema],
              ["Worker schema", health.workerSchema],
              ["Workers available", health.workersAvailable],
            ].map(([label, value]) => (
              <article key={String(label)} className="rounded-lg border border-[var(--border-subtle)] bg-[#0f1723] p-5">
                <p className="text-xs text-[var(--text-muted)]">{String(label)}</p>
                <p className={`mt-2 text-lg font-semibold ${value ? "text-emerald-300" : "text-red-300"}`}>{value ? "Healthy" : "Unavailable"}</p>
              </article>
            ))}
          </div>
        )}
      </div>
    </OperationsShell>
  );
}
