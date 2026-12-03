"use client";

import { useEffect, useState } from "react";
import { OperationsShell } from "@/features/job-queue/components/OperationsShell";

type Job = { id: string; type: string; status: string; attempts: number; max_attempts: number; error: string | null; created_at: string };

export default function DeadLetterPage() {
  const [jobs, setJobs] = useState<Job[]>([]);
  const [error, setError] = useState(false);
  async function load() {
    try {
      const response = await fetch("/api/projects/job-queue/jobs", { cache: "no-store" });
      if (!response.ok) throw new Error();
      setJobs((await response.json()).jobs.filter((job: Job) => job.status === "dead"));
      setError(false);
    } catch { setError(true); }
  }
  useEffect(() => {
    const initial = window.setTimeout(() => void load(), 0);
    const timer = setInterval(load, 5_000);
    return () => {
      clearTimeout(initial);
      clearInterval(timer);
    };
  }, []);

  async function replay(id: string) {
    await fetch(`/api/projects/job-queue/jobs/${id}/replay`, { method: "POST" });
    await load();
  }

  return (
    <OperationsShell>
      <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8">
        <p className="eyebrow">Terminal workloads</p>
        <h1 className="mt-2 text-2xl font-semibold">Dead Letter</h1>
        {error && <div role="alert" className="mt-5 rounded-md border border-amber-400/20 bg-amber-400/10 px-4 py-3 text-sm text-amber-200">Dead-letter data is stale.</div>}
        {jobs.length === 0 ? (
          <div className="mt-6 rounded-lg border border-dashed border-[var(--border-default)] px-5 py-10 text-sm text-[var(--text-muted)]">No dead-letter jobs.</div>
        ) : (
          <div className="mt-6 overflow-hidden rounded-lg border border-[var(--border-subtle)]">
            <table className="w-full text-left">
              <thead className="border-b border-[var(--border-subtle)] text-[10px] uppercase tracking-[0.14em] text-[var(--text-muted)]"><tr><th className="px-4 py-3">Job</th><th className="px-4 py-3">Type</th><th className="px-4 py-3">Attempts</th><th className="px-4 py-3 text-right">Action</th></tr></thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {jobs.map((job) => (
                  <tr key={job.id} className="bg-[#0f1723]">
                    <td className="px-4 py-4"><code className="text-xs text-blue-300">{job.id.slice(0, 8)}</code><p className="mt-1 max-w-xs truncate text-xs text-red-300">{job.error}</p></td>
                    <td className="px-4 py-4 text-sm">{job.type}</td>
                    <td className="px-4 py-4 text-sm">{job.attempts}/{job.max_attempts}</td>
                    <td className="px-4 py-4 text-right"><button onClick={() => void replay(job.id)} className="rounded border border-[var(--border-default)] px-3 py-2 text-xs hover:bg-white/[0.04]">Replay</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </OperationsShell>
  );
}
