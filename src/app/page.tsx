import { JobQueueDashboard } from "@/features/job-queue/components/JobQueueDashboard";

export default function Home() {
  return (
    <main className="min-h-screen bg-[#070b12] text-slate-100">
      <div className="mx-auto max-w-[1600px] px-4 py-6 sm:px-6 lg:px-8">
        <JobQueueDashboard />
      </div>
    </main>
  );
}
