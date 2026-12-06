import { and, eq, inArray, sql } from "drizzle-orm"

import { handler, json } from "@/lib/api/http"
import * as t from "@/lib/db/schema"

/** Sidebar counters: pending orders, items needing restock, unresolved tickets. Only for modules the user can read. */
export const GET = handler(null, async ({ actor, db }) => {
  const badges: Record<string, number> = {}
  if (actor.permissions.has("orders:read")) {
    const [row] = await db.select({ value: sql<number>`count(*)::int` }).from(t.orders).where(eq(t.orders.status, "pending"))
    badges.orders = row?.value ?? 0
  }
  if (actor.permissions.has("inventory:read")) {
    const [row] = await db.select({ value: sql<number>`count(*)::int` }).from(t.inventory).where(sql`${t.inventory.onHand} - ${t.inventory.reserved} <= ${t.inventory.reorderPoint}`)
    badges.inventory = row?.value ?? 0
  }
  if (actor.permissions.has("tickets:read")) {
    const [row] = await db.select({ value: sql<number>`count(*)::int` }).from(t.supportTickets).where(and(inArray(t.supportTickets.status, ["open", "in_progress", "waiting"])))
    badges.tickets = row?.value ?? 0
  }
  return json(badges)
})
