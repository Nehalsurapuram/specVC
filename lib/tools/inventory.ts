import { and, eq, inArray } from "drizzle-orm"
import { z } from "zod"

import { resolveDateRange } from "@/lib/intent/dates"
import * as t from "@/lib/db/schema"
import { ListQuerySchema, newId } from "@/lib/queries/common"
import { listInventory, lowStockItems, topProducts } from "@/lib/queries/inventory"
import { DEFAULT_RETRY, WorkflowError } from "@/lib/workflow/errors"

import { Limit, money, OptionalDateRange, plural, RecordId } from "./shared"
import { defineTool } from "./types"

const StockItem = z.object({
  id: z.string(),
  sku: z.string(),
  name: z.string(),
  category: z.string(),
  available: z.number(),
  onHand: z.number(),
  reorderPoint: z.number(),
  reorderQuantity: z.number(),
  stockState: z.string(),
  openRestockTasks: z.number(),
  unitsSold30d: z.number(),
})

export const checkInventory = defineTool({
  name: "checkInventory",
  example: "Show products with low inventory.",
  title: "Check inventory",
  description: "Reads stock levels. With lowStockOnly it returns products at or below their reorder point (or out of stock), most urgent first.",
  module: "inventory",
  inputSchema: z.object({ lowStockOnly: z.boolean().default(true), category: z.string().max(60).nullable().default(null), productIds: z.array(RecordId).max(100).default([]), limit: Limit(50, 200) }),
  outputSchema: z.object({ total: z.number(), items: z.array(StockItem), ids: z.array(z.string()), outOfStock: z.number(), needingRestock: z.array(z.string()) }),
  permissions: ["inventory:read"],
  risk: "low",
  kind: "read",
  requiresConfirmation: false,
  retry: DEFAULT_RETRY,
  timeoutMs: 8_000,
  expectedResult: (input) => (input.lowStockOnly ? "Products at or below their reorder point" : "Current stock levels"),
  async execute(input, ctx) {
    const rows = input.lowStockOnly && input.productIds.length === 0
      ? await lowStockItems(ctx.db, { category: input.category, limit: input.limit })
      : (await listInventory(ctx.db, ListQuerySchema.parse({ pageSize: input.limit, filters: { ids: input.productIds, category: input.category ?? undefined, stock: input.lowStockOnly ? ["low", "out"] : undefined } }))).rows
    const items = rows.map((row) => ({ id: row.id, sku: row.sku, name: row.name, category: row.category, available: row.available, onHand: row.onHand, reorderPoint: row.reorderPoint, reorderQuantity: row.reorderQuantity, stockState: row.stockState, openRestockTasks: row.openRestockTasks, unitsSold30d: row.unitsSold30d }))
    const needingRestock = items.filter((item) => item.stockState !== "ok" && item.openRestockTasks === 0).map((item) => item.id)
    const outOfStock = items.filter((item) => item.stockState === "out").length
    return {
      output: { total: items.length, items, ids: items.map((item) => item.id), outOfStock, needingRestock },
      effects: {
        summary: input.lowStockOnly
          ? `${plural(items.length, "product")} at or below reorder point (${outOfStock} out of stock); ${needingRestock.length} without an open restock task.`
          : `Read stock for ${plural(items.length, "product")}.`,
      },
    }
  },
  async verify(input, output) {
    const ok = !input.lowStockOnly || output.items.every((item) => item.available <= item.reorderPoint)
    return { ok, expected: "every item is at or below its reorder point", actual: ok ? "all items qualify" : "an item above reorder point was returned", message: ok ? "Stock levels confirmed against reorder points." : "An item above its reorder point was returned." }
  },
})

export const compareProducts = defineTool({
  name: "compareProducts",
  example: "Compare the three highest-selling products.",
  title: "Compare products",
  description: "Compares products by units sold, revenue, margin and stock over a date range. With no product ids it compares the top sellers by revenue.",
  module: "products",
  inputSchema: z.object({ productIds: z.array(RecordId).max(10).default([]), top: z.number().int().min(2).max(10).default(3), dateRange: OptionalDateRange }),
  outputSchema: z.object({
    range: z.object({ from: z.string(), to: z.string(), label: z.string() }),
    products: z.array(z.object({ id: z.string(), sku: z.string(), name: z.string(), category: z.string(), unitsSold: z.number(), revenueCents: z.number(), marginCents: z.number(), marginRate: z.number(), orders: z.number(), available: z.number(), revenueShare: z.number() })),
    findings: z.array(z.string()),
  }),
  permissions: ["products:read"],
  risk: "low",
  kind: "read",
  requiresConfirmation: false,
  retry: DEFAULT_RETRY,
  timeoutMs: 10_000,
  expectedResult: (input) => (input.productIds.length ? `A comparison of ${input.productIds.length} products` : `A comparison of the ${input.top} highest-selling products`),
  async execute(input, ctx) {
    const range = resolveDateRange(input.dateRange ?? { preset: "last_30_days", from: null, to: null }, ctx.now)
    const rows = await topProducts(ctx.db, range.from, range.to, input.productIds.length || input.top, input.productIds.length ? input.productIds : undefined)
    const totalRevenue = rows.reduce((sum, row) => sum + row.revenueCents, 0)
    const products = rows.map((row) => ({ ...row, marginRate: row.revenueCents ? row.marginCents / row.revenueCents : 0, revenueShare: totalRevenue ? row.revenueCents / totalRevenue : 0 }))
    const findings: string[] = []
    const [first, second] = products
    if (first) findings.push(`${first.name} leads with ${money(first.revenueCents)} from ${plural(first.unitsSold, "unit")}.`)
    if (first && second && second.revenueCents > 0) findings.push(`${first.name} earned ${((first.revenueCents / second.revenueCents - 1) * 100).toFixed(0)}% more than ${second.name}.`)
    const bestMargin = [...products].sort((a, b) => b.marginRate - a.marginRate)[0]
    if (bestMargin) findings.push(`${bestMargin.name} has the best margin (${(bestMargin.marginRate * 100).toFixed(0)}%).`)
    const lowStock = products.filter((product) => product.available < product.unitsSold / 4)
    if (lowStock.length) findings.push(`Stock is thin for ${lowStock.map((product) => product.name).join(", ")} relative to sales.`)
    return {
      output: { range: { from: range.fromDay, to: range.toDay, label: range.label }, products, findings },
      effects: { summary: `Compared ${plural(products.length, "product")} over ${range.label}.` },
    }
  },
  async verify(_input, output) {
    const sorted = output.products.every((product, index, all) => index === 0 || all[index - 1]!.revenueCents >= product.revenueCents)
    return { ok: sorted, expected: "products ranked by revenue", actual: sorted ? "ranked" : "unordered", message: sorted ? "Products are ranked by revenue." : "Products are not ranked by revenue." }
  },
})

export const createRestockTask = defineTool({
  name: "createRestockTask",
  example: "Identify products with low inventory and create restocking tasks.",
  title: "Create restocking tasks",
  description: "Creates one restock task per product (reorder quantity by default). Skips products that already have an open restock task. Needs confirmation because it commits purchasing work.",
  module: "tasks",
  inputSchema: z.object({
    productIds: z.array(RecordId).min(1).max(50),
    quantities: z.record(RecordId, z.number().int().min(1).max(100_000)).default({}),
    priority: z.enum(t.TASK_PRIORITIES).default("high"),
    dueInDays: z.number().int().min(1).max(60).default(3),
  }),
  outputSchema: z.object({ created: z.array(z.object({ taskId: z.string(), productId: z.string(), sku: z.string(), name: z.string(), quantity: z.number() })), skipped: z.array(z.object({ productId: z.string(), reason: z.string() })), taskIds: z.array(z.string()) }),
  permissions: ["tasks:create", "inventory:write"],
  risk: "medium",
  kind: "write",
  requiresConfirmation: true,
  async confirmationSummary(input, ctx) {
    const rows = await ctx.db
      .select({ id: t.products.id, name: t.products.name, sku: t.products.sku, reorderQuantity: t.inventory.reorderQuantity, costCents: t.products.costCents })
      .from(t.products)
      .innerJoin(t.inventory, eq(t.inventory.productId, t.products.id))
      .where(inArray(t.products.id, input.productIds))
    const lines = rows.map((row) => ({ sku: row.sku, name: row.name, quantity: input.quantities[row.id] ?? row.reorderQuantity, estimatedCost: money((input.quantities[row.id] ?? row.reorderQuantity) * row.costCents) }))
    const cost = rows.reduce((sum, row) => sum + (input.quantities[row.id] ?? row.reorderQuantity) * row.costCents, 0)
    return { summary: `Create ${plural(rows.length, "restock task")} (estimated purchase cost ${money(cost)}).`, details: { items: lines, priority: input.priority } }
  },
  retry: DEFAULT_RETRY,
  timeoutMs: 10_000,
  expectedResult: (input) => `${plural(input.productIds.length, "restock task")} exist for the selected products`,
  async preconditions(input, ctx) {
    const rows = await ctx.db.select({ id: t.products.id }).from(t.products).where(inArray(t.products.id, input.productIds))
    if (rows.length !== new Set(input.productIds).size) return { ok: false, kind: "not_found", reason: "One or more products do not exist." }
    return { ok: true }
  },
  async execute(input, ctx) {
    const products = await ctx.db
      .select({ id: t.products.id, name: t.products.name, sku: t.products.sku, reorderQuantity: t.inventory.reorderQuantity })
      .from(t.products)
      .innerJoin(t.inventory, eq(t.inventory.productId, t.products.id))
      .where(inArray(t.products.id, input.productIds))
    const created: { taskId: string; productId: string; sku: string; name: string; quantity: number }[] = []
    const skipped: { productId: string; reason: string }[] = []
    const due = new Date(ctx.now.getTime() + input.dueInDays * 86_400_000)
    for (const product of products) {
      if (ctx.signal.aborted) throw new WorkflowError("cancelled", "The workflow was cancelled.")
      const key = `${ctx.idempotencyKey}:${product.id}`
      // A retry of this step finds the task it already created instead of creating another.
      const [existingForKey] = await ctx.db.select({ id: t.tasks.id, quantity: t.tasks.quantity }).from(t.tasks).where(eq(t.tasks.idempotencyKey, key)).limit(1)
      if (existingForKey) {
        created.push({ taskId: existingForKey.id, productId: product.id, sku: product.sku, name: product.name, quantity: existingForKey.quantity ?? product.reorderQuantity })
        continue
      }
      const [open] = await ctx.db
        .select({ id: t.tasks.id })
        .from(t.tasks)
        .where(and(eq(t.tasks.productId, product.id), eq(t.tasks.type, "restock"), inArray(t.tasks.status, ["open", "in_progress"])))
        .limit(1)
      if (open) {
        skipped.push({ productId: product.id, reason: `Already has open restock task ${open.id}.` })
        continue
      }
      const quantity = input.quantities[product.id] ?? product.reorderQuantity
      const taskId = newId("tsk")
      await ctx.db
        .insert(t.tasks)
        .values({
          id: taskId,
          title: `Restock ${product.name} (${product.sku})`,
          description: `Reorder ${quantity} units. Created by workflow ${ctx.workflowId ?? "(direct)"} for ${ctx.actor.name}.`,
          type: "restock",
          status: "open",
          priority: input.priority,
          productId: product.id,
          quantity,
          createdBy: ctx.actor.id,
          workflowId: ctx.workflowId ?? null,
          idempotencyKey: key,
          dueAt: due,
          createdAt: ctx.now,
          updatedAt: ctx.now,
        })
        .onConflictDoNothing({ target: t.tasks.idempotencyKey })
      const [row] = await ctx.db.select({ id: t.tasks.id }).from(t.tasks).where(eq(t.tasks.idempotencyKey, key)).limit(1)
      created.push({ taskId: row?.id ?? taskId, productId: product.id, sku: product.sku, name: product.name, quantity })
    }
    return {
      output: { created, skipped, taskIds: created.map((task) => task.taskId) },
      effects: {
        summary: `Created ${plural(created.length, "restock task")}${skipped.length ? `; skipped ${skipped.length} with an open task` : ""}.`,
        previousState: { openRestockTasks: skipped.length },
        newState: { createdTasks: created.map((task) => `${task.taskId} (${task.sku} × ${task.quantity})`) },
        actions: [{ type: "refresh", resources: ["tasks", "inventory", "metrics"] }],
      },
    }
  },
  postcondition: (_input, output) =>
    output.taskIds.length === 0
      ? null
      : {
          read: { tool: "readRecords", input: { resource: "tasks", ids: output.taskIds } },
          field: "open restock tasks",
          expected: String(output.taskIds.length),
          actual: (read) => String((read as { records: { status: string }[] }).records.filter((record) => record.status === "open").length),
        },
  async compensate(_input, output, ctx) {
    if (output.taskIds.length === 0) return { summary: "No tasks to cancel." }
    await ctx.db.update(t.tasks).set({ status: "cancelled", updatedAt: ctx.now }).where(and(inArray(t.tasks.id, output.taskIds), eq(t.tasks.status, "open")))
    return { summary: `Cancelled ${plural(output.taskIds.length, "restock task")} created by this workflow.`, restored: { cancelled: output.taskIds } }
  },
})

