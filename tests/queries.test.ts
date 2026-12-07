import { afterAll, beforeAll, describe, expect, it } from "vitest"

import type { DatabaseHandle } from "@/lib/db/client"
import { createTestDatabase } from "@/lib/db/testing"
import { ListQuerySchema } from "@/lib/queries/common"
import { listCustomers } from "@/lib/queries/customers"
import { listUsers } from "@/lib/queries/users"

/**
 * Correlated subqueries in single-table selects (open tickets, order counts,
 * lifetime value, workflow step counts). These once bound to the wrong table
 * and returned 0 for every row while the WHERE clause used the right value.
 */

let handle: DatabaseHandle

beforeAll(async () => {
  handle = await createTestDatabase()
}, 120_000)

afterAll(async () => {
  await handle?.close()
})

describe("customer aggregates", () => {
  it("counts open tickets per customer, consistent with the unresolved filter", async () => {
    const unresolved = await listCustomers(handle.db, ListQuerySchema.parse({ pageSize: 200, filters: { tickets: "unresolved" } }))
    expect(unresolved.total).toBeGreaterThan(0)
    expect(unresolved.rows.every((row) => row.openTickets > 0)).toBe(true)

    const all = await listCustomers(handle.db, ListQuerySchema.parse({ pageSize: 500 }))
    expect(all.rows.filter((row) => row.openTickets > 0)).toHaveLength(unresolved.total)
  })

  it("computes order counts and lifetime value", async () => {
    const all = await listCustomers(handle.db, ListQuerySchema.parse({ pageSize: 500 }))
    expect(all.rows.some((row) => row.orderCount > 0)).toBe(true)
    expect(all.rows.some((row) => row.lifetimeValueCents > 0)).toBe(true)
    expect(all.rows.some((row) => row.lastOrderAt !== null)).toBe(true)
  })
})

describe("user aggregates", () => {
  it("returns a number for each user's workflow count", async () => {
    const users = await listUsers(handle.db, ListQuerySchema.parse({ pageSize: 50 }))
    expect(users.rows.length).toBeGreaterThan(0)
    expect(users.rows.every((row) => Number.isInteger(row.workflows))).toBe(true)
  })
})
