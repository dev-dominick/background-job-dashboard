# RC3 Local Benchmark Evidence

## Method

- Local macOS host
- PostgreSQL 16 on loopback
- Isolated `background_job_dashboard_migration_check` database
- Next.js development server on `127.0.0.1:3002`
- Two independent worker processes
- Synthetic jobs only

## Submission throughput

Thirty sequential 50 ms simulated jobs were submitted through the public JSON API.

- Dataset: 30 jobs
- Elapsed: 0.820 seconds
- Measured throughput: 36.60 submissions/second

This measures local HTTP/API and database write throughput, not production workload capacity.

## Execution observation

Two independent workers completed the benchmark jobs concurrently. The first 30-job observation retained
pending work briefly due to worker polling and 50 ms job duration; after five seconds, 25 were completed
and 6 remained pending. Later polling continued until completion.

The curated demo also produced:

- Completed jobs
- Retry-waiting behavior
- Terminal dead-letter behavior

No percentile latency claims are made because this run did not collect a sufficiently large,
persisted latency distribution.
