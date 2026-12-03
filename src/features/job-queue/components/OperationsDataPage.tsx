"use client";

import { useEffect, useState, type ReactNode } from "react";

export function OperationsDataPage({
  title,
  eyebrow,
  children,
}: {
  title: string;
  eyebrow: string;
  children: (data: unknown, reload: () => Promise<void>) => ReactNode;
}) {
  const [data, setData] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  async function reload() {
    setLoading(true);
    try {
      const response = await fetch(window.location.pathname === "/dead-letter" ? "/api/projects/job-queue/jobs" : "/api/projects/job-queue/events", { cache: "no-store" });
      if (!response.ok) throw new Error("Unable to load operational data");
      setData(await response.json());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to load operational data");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    const initial = window.setTimeout(() => void reload(), 0);
    const timer = setInterval(reload, 10_000);
    return () => {
      clearTimeout(initial);
      clearInterval(timer);
    };
  }, []);

  return (
    <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8">
      <div className="mb-6">
        <p className="eyebrow">{eyebrow}</p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight">{title}</h1>
      </div>
      {loading && data === null ? (
        <p className="text-sm text-[var(--text-muted)]">Loading operational data…</p>
      ) : error ? (
        <div role="alert" className="rounded-md border border-red-400/20 bg-red-400/10 px-4 py-3 text-sm text-red-200">{error}</div>
      ) : children(data, reload)}
    </div>
  );
}
