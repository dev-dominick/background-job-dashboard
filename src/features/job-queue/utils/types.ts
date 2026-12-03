export type JobStatus = "pending" | "running" | "completed" | "failed" | "dead" | "cancelled";
export type JobType = "simulate_work" | "cleanup_expired_polls" | "send_email_mock";

export type Job = {
  id: string;
  type: JobType;
  payload: Record<string, unknown>;
  status: JobStatus;
  priority: number;
  attempts: number;
  max_attempts: number;
  scheduled_at: Date;
  started_at: Date | null;
  completed_at: Date | null;
  error: string | null;
  created_at: Date;
  source: string | null;
};

export type JobStats = {
  pending: number;
  running: number;
  completed: number;
  failed: number;
  dead: number;
};

export type WorkerStatus = {
  id: string;
  name: string;
  status: "idle" | "busy" | "draining" | "stopped";
  concurrency: number;
  lastHeartbeatAt: Date | null;
  startedAt: Date;
  stoppedAt: Date | null;
  activeExecutions: number;
  completedCount: number;
  failedCount: number;
};

export type ExecutionEvent = {
  id: string;
  jobId: string | null;
  workerId: string | null;
  attemptId: string | null;
  eventType: string;
  message: string | null;
  metadata: Record<string, unknown>;
  createdAt: Date;
};
