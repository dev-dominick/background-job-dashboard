import { JobQueueDashboard } from "@/features/job-queue/components/JobQueueDashboard";

export default function Home() {
  return (
    <main className="min-h-screen text-slate-100">
      <div className="mx-auto max-w-[1600px] px-4 py-6 sm:px-6 lg:px-8">
        <header className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-(--border-subtle) bg-(--surface-overlay) px-4 py-3">
          <div>
            <p className="text-[11px] uppercase tracking-[0.16em] text-(--text-muted)">Operations console</p>
            <p className="text-lg font-semibold tracking-tight text-(--text-primary)">
              Background jobs
            </p>
          </div>
          <p className="text-xs text-(--text-secondary)">
            Queue orchestration · workers · retry controls
          </p>
        </header>
        <JobQueueDashboard />
      </div>
    </main>
  );
}
