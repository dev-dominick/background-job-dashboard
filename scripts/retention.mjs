import postgres from "postgres";

const databaseUrl = process.env.DATABASE_URL?.trim();
if (!databaseUrl) throw new Error("DATABASE_URL is required");
const sql = postgres(databaseUrl, {
  ssl: process.env.DB_SSL_REQUIRE?.trim().toLowerCase() === "true" ? "require" : false,
  max: 2,
});

await sql.begin(async (tx) => {
  await tx`
    DELETE FROM execution_events
    WHERE ctid IN (
      SELECT ctid FROM execution_events
      WHERE created_at < NOW() - INTERVAL '30 days'
      ORDER BY created_at
      LIMIT 5000
    )
  `;
  await tx`
    DELETE FROM idempotency_records
    WHERE ctid IN (
      SELECT ctid FROM idempotency_records
      WHERE expires_at < NOW()
      ORDER BY expires_at
      LIMIT 5000
    )
  `;
  await tx`
    DELETE FROM rate_limit_records
    WHERE ctid IN (
      SELECT ctid FROM rate_limit_records
      WHERE window_started_at < NOW() - INTERVAL '1 day'
      ORDER BY window_started_at
      LIMIT 5000
    )
  `;
  await tx`
    DELETE FROM jobs
    WHERE id IN (
      SELECT id FROM jobs
      WHERE retention_expires_at IS NOT NULL
        AND retention_expires_at < NOW()
      ORDER BY retention_expires_at
      LIMIT 500
    )
  `;
});

await sql.end();
