import { OperationsShell } from "@/features/job-queue/components/OperationsShell";
import { OverviewWorkspace } from "@/features/job-queue/components/OverviewWorkspace";

export default function OverviewPage() {
  return (
    <OperationsShell>
      <OverviewWorkspace />
    </OperationsShell>
  );
}
