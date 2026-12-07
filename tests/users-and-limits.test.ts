import { eq } from "drizzle-orm"
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest"

import { RESOURCES } from "@/lib/api/resources"
import { loadActor } from "@/lib/auth/actor"
import { clearRateLimit, hitRateLimit } from "@/lib/auth/rate-limit"
import type { DatabaseHandle } from "@/lib/db/client"
import * as t from "@/lib/db/schema"
import { createTestDatabase } from "@/lib/db/testing"
import type { Actor } from "@/lib/tools/types"

let handle: DatabaseHandle
let admin: Actor
const updateUser = (actor: Actor, id: string, body: unknown) => RESOURCES.users.update!(handle.db, actor, id, body)

beforeAll(async () => {
  handle = await createTestDatabase()
  admin = (await loadActor(handle.db, "usr_admin"))!
}, 120_000)

afterAll(async () => {
  await handle?.close()
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe("shared rate limiter", () => {
  it("counts concurrent attempts exactly once each", async () => {
    const key = `account:victim-${Date.now()}@example.com`
    const results = await Promise.all(Array.from({ length: 25 }, () => hitRateLimit(handle.db, key, 20, 60_000)))
    expect(results.filter(Boolean)).toHaveLength(5)
  })

  it("starts a new window once the old one ends, and can be cleared", async () => {
    const key = `ip:${Date.now()}`
    const start = new Date("2026-12-07T10:00:00Z")
    expect(await hitRateLimit(handle.db, key, 1, 60_000, start)).toBe(false)
    expect(await hitRateLimit(handle.db, key, 1, 60_000, new Date(start.getTime() + 30_000))).toBe(true)
    expect(await hitRateLimit(handle.db, key, 1, 60_000, new Date(start.getTime() + 60_000))).toBe(false)
    await clearRateLimit(handle.db, key)
    expect(await hitRateLimit(handle.db, key, 1, 60_000, new Date(start.getTime() + 61_000))).toBe(false)
  })

  it("stores only a hash of the key", async () => {
    const key = "203.0.113.9:someone@example.com"
    await hitRateLimit(handle.db, key, 8, 60_000)
    const rows = await handle.db.select().from(t.rateLimits)
    expect(rows.some((row) => row.key.includes("someone") || row.key.includes("203.0.113.9"))).toBe(false)
    expect(rows.every((row) => /^[0-9a-f]{64}$/.test(row.key))).toBe(true)
  })
})

describe("user administration", () => {
  it("keeps the demo accounts as seeded while one-click demo sign-in is on", async () => {
    await expect(updateUser(admin, "usr_manager", { role: "viewer" })).rejects.toThrow(/Demo accounts cannot be changed/)
    await expect(updateUser(admin, "usr_viewer", { status: "disabled" })).rejects.toThrow(/Demo accounts cannot be changed/)
    const [manager] = await handle.db.select().from(t.users).where(eq(t.users.id, "usr_manager"))
    expect(manager.roleId).toBe("manager")
    // Other accounts can still be managed.
    const changed = (await updateUser(admin, "usr_loconnor", { role: "manager" })) as { role: string }
    expect(changed.role).toBe("manager")
    await updateUser(admin, "usr_loconnor", { role: "viewer" })
  })

  it("never leaves zero administrators when two demote each other at once", async () => {
    vi.stubEnv("DEMO_LOGIN_ENABLED", "false")
    await updateUser(admin, "usr_jblake", { role: "admin" })
    const second = (await loadActor(handle.db, "usr_jblake"))!
    const outcomes = await Promise.allSettled([updateUser(admin, "usr_jblake", { role: "manager" }), updateUser(second, "usr_admin", { role: "manager" })])
    expect(outcomes.filter((outcome) => outcome.status === "fulfilled")).toHaveLength(1)
    const rejected = outcomes.find((outcome) => outcome.status === "rejected") as PromiseRejectedResult
    expect(String(rejected.reason)).toMatch(/last active administrator/)
    const admins = await handle.db.select().from(t.users).where(eq(t.users.roleId, "admin"))
    expect(admins).toHaveLength(1)
  })

})
