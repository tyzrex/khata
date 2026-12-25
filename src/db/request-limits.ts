import { createHash } from "node:crypto";
import { sql } from "drizzle-orm";
import { getDb } from "@/db/client";
import type { RateLimitResult } from "@/server/request-guard";

export async function takeSharedLimit(name: string, value: string, limit: number, windowMs: number): Promise<RateLimitResult> {
  const key = createHash("sha256").update(JSON.stringify([name, value])).digest("hex");
  const db = getDb();
  const result = await db.execute<{ count: number; retry: number }>(sql`
    INSERT INTO request_limits (key, count, expires_at)
    VALUES (${key}, 1, now() + ${windowMs}::bigint * interval '1 millisecond')
    ON CONFLICT (key) DO UPDATE SET
      count = CASE WHEN request_limits.expires_at <= now() THEN 1 ELSE request_limits.count + 1 END,
      expires_at = CASE WHEN request_limits.expires_at <= now() THEN excluded.expires_at ELSE request_limits.expires_at END
    RETURNING count, ceil(extract(epoch FROM (expires_at - now())))::int AS retry
  `);
  if (Math.random() < 0.01) {
    await db.execute(sql`DELETE FROM request_limits WHERE expires_at <= now()`);
    await db.execute(sql`DELETE FROM rate_limit WHERE last_request < extract(epoch FROM now() - interval '1 day') * 1000`);
  }
  const row = result.rows[0];
  return row.count <= limit ? { ok: true } : { ok: false, retryAfter: Math.max(1, row.retry) };
}
