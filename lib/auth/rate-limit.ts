import "server-only"

import { createHash } from "node:crypto"

import { eq, lt, sql } from "drizzle-orm"

import type { Database } from "@/lib/db/client"
import * as t from "@/lib/db/schema"

/**
 * Fixed-window rate limiting stored in the database, so every server instance
 * (each Vercel function, every `next start` process) shares the same counters.
 *
 * One `INSERT ... ON CONFLICT DO UPDATE` both creates and increments a window;
 * PostgreSQL locks the row for the update, so concurrent requests are counted
 * exactly once each. Keys are hashed before they are stored.
 */

const hash = (key: string) => createHash("sha256").update(key).digest("hex")

/** Counts one attempt for `key`. Returns true when this attempt is over `limit` in the current window. */
export async function hitRateLimit(db: Database, key: string, limit: number, windowMs: number, now = new Date()): Promise<boolean> {
  const resetAt = new Date(now.getTime() + windowMs)
  const expired = sql`${t.rateLimits.resetAt} <= ${now.toISOString()}::timestamptz`
  const [row] = await db
    .insert(t.rateLimits)
    .values({ key: hash(key), count: 1, resetAt })
    .onConflictDoUpdate({
      target: t.rateLimits.key,
      set: {
        count: sql`case when ${expired} then 1 else ${t.rateLimits.count} + 1 end`,
        resetAt: sql`case when ${expired} then ${resetAt.toISOString()}::timestamptz else ${t.rateLimits.resetAt} end`,
      },
    })
    .returning({ count: t.rateLimits.count })
  // Housekeeping now and then: drop windows that ended over an hour ago.
  if (Math.random() < 0.01) await db.delete(t.rateLimits).where(lt(t.rateLimits.resetAt, new Date(now.getTime() - 3_600_000)))
  return row.count > limit
}

export async function clearRateLimit(db: Database, key: string) {
  await db.delete(t.rateLimits).where(eq(t.rateLimits.key, hash(key)))
}
