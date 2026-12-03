import { OperationsShell } from "@/features/job-queue/components/OperationsShell";
import { JobQueueDashboard } from "@/features/job-queue/components/JobQueueDashboard";

export default function JobsPage() {
  return (
    <OperationsShell>
      <div className="mx-auto max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8">
        <JobQueueDashboard />
      </div>
    </OperationsShell>
  );
}
