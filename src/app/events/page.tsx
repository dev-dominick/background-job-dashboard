"use client";

import { useEffect, useState } from "react";
import { OperationsShell } from "@/features/job-queue/components/OperationsShell";

type Event = { id: string; eventType: string; jobId: string | null; workerId: string | null; message: string | null; createdAt: string };

export default function EventsPage() {
  const [events, setEvents] = useState<Event[]>([]);
  const [filter, setFilter] = useState("");
  const [error, setError] = useState(false);
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const response = await fetch("/api/projects/job-queue/events?limit=200", { cache: "no-store" });
        if (!response.ok) throw new Error();
        setEvents((await response.json()).events);
        if (active) setError(false);
      } catch { if (active) setError(true); }
    }
    void load();
    const timer = setInterval(load, 5_000);
    return () => { active = false; clearInterval(timer); };
  }, []);
  const filtered = events.filter((event) => !filter || event.eventType.includes(filter));

  return (
    <OperationsShell>
      <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div><p className="eyebrow">Persisted history</p><h1 className="mt-2 text-2xl font-semibold">Execution Events</h1></div>
          <input value={filter} onChange={(event) => setFilter(event.target.value)} placeholder="Filter event type" className="h-10 rounded-md border border-[var(--border-default)] bg-[var(--surface-input)] px-3 text-sm" />
        </div>
        {error && <div role="alert" className="mt-5 rounded-md border border-amber-400/20 bg-amber-400/10 px-4 py-3 text-sm text-amber-200">Event history is stale.</div>}
        {filtered.length === 0 ? (
          <div className="mt-6 rounded-lg border border-dashed border-[var(--border-default)] px-5 py-10 text-sm text-[var(--text-muted)]">No execution events match.</div>
        ) : (
          <div className="mt-6 overflow-hidden rounded-lg border border-[var(--border-subtle)]">
            {filtered.map((event) => (
              <article key={event.id} className="grid gap-2 border-b border-[var(--border-subtle)] bg-[#0f1723] px-4 py-4 last:border-b-0 md:grid-cols-[180px_180px_1fr]">
                <p className="font-mono text-xs text-blue-300">{event.eventType}</p>
                <p className="font-mono text-xs text-[var(--text-muted)]">{event.jobId?.slice(0, 8) || "—"}</p>
                <div><p className="text-sm">{event.message || "Persisted event"}</p><p className="mt-1 text-xs text-[var(--text-muted)]">{new Date(event.createdAt).toLocaleString()}</p></div>
              </article>
            ))}
          </div>
        )}
      </div>
    </OperationsShell>
  );
}
