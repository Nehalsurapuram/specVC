import { and, asc, desc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm"

import type { Database } from "@/lib/db/client"
import * as t from "@/lib/db/schema"

import { countAll, filterValues, likeTerm, offset, orderBy, pageOf, type ListResult, type ParsedListQuery } from "./common"

export const INVENTORY_FILTERS = ["category", "stock"] as const
export const STOCK_STATES = ["out", "low", "ok"] as const
export type StockState = (typeof STOCK_STATES)[number]

const available = sql<number>`(${t.inventory.onHand} - ${t.inventory.reserved})`
const stockState = sql<StockState>`case when ${t.inventory.onHand} - ${t.inventory.reserved} <= 0 then 'out' when ${t.inventory.onHand} - ${t.inventory.reserved} <= ${t.inventory.reorderPoint} then 'low' else 'ok' end`
// Correlated subqueries name their tables explicitly. Drizzle prints columns without the table name in a
// single-table select list, so `${t.customers.id}` inside a subquery would bind to the inner table's id.
const openRestock = sql<number>`(select count(*)::int from "tasks" tk where tk."product_id" = "products"."id" and tk."type" = 'restock' and tk."status" in ('open','in_progress'))`
const sold30 = sql<number>`(select coalesce(sum(oi."quantity"), 0)::int from "order_items" oi join "orders" o on o."id" = oi."order_id" where oi."product_id" = "products"."id" and o."status" in ('processing','shipped','delivered') and o."created_at" > now() - interval '30 days')`

const columns = {
  id: t.products.id,
  inventoryId: t.inventory.id,
  sku: t.products.sku,
  name: t.products.name,
  category: t.products.category,
  status: t.products.status,
  priceCents: t.products.priceCents,
  costCents: t.products.costCents,
  warehouse: t.inventory.warehouse,
  onHand: t.inventory.onHand,
  reserved: t.inventory.reserved,
  available,
  reorderPoint: t.inventory.reorderPoint,
  reorderQuantity: t.inventory.reorderQuantity,
  stockState,
  openRestockTasks: openRestock,
  unitsSold30d: sold30,
  updatedAt: t.inventory.updatedAt,
}

export type InventoryRecord = {
  id: string
  inventoryId: string
  sku: string
  name: string
  category: string
  status: string
  priceCents: number
  costCents: number
  warehouse: string
  onHand: number
  reserved: number
  available: number
  reorderPoint: number
  reorderQuantity: number
  stockState: StockState
  openRestockTasks: number
  unitsSold30d: number
  updatedAt: Date
}

function where(query: ParsedListQuery): SQL | undefined {
  const conditions: (SQL | undefined)[] = []
  const categories = filterValues(query, "category")
  if (categories.length) conditions.push(inArray(t.products.category, categories.slice(0, 20)))
  const stock = filterValues(query, "stock").filter((value): value is StockState => (STOCK_STATES as readonly string[]).includes(value))
  if (stock.length) conditions.push(inArray(stockState, stock))
  const ids = filterValues(query, "ids")
  if (ids.length) conditions.push(inArray(t.products.id, ids.slice(0, 200)))
  if (query.search?.trim()) {
    const term = likeTerm(query.search)
    conditions.push(or(ilike(t.products.name, term), ilike(t.products.sku, term), ilike(t.products.category, term)))
  }
  return and(...conditions)
}

function base(db: Database) {
  return db.select(columns).from(t.products).innerJoin(t.inventory, eq(t.inventory.productId, t.products.id))
}

export async function listInventory(db: Database, query: ParsedListQuery): Promise<ListResult<InventoryRecord>> {
  const filter = where(query)
  const rows = await base(db)
    .where(filter)
    .orderBy(...orderBy(query, { name: t.products.name, sku: t.products.sku, available, onHand: t.inventory.onHand, category: t.products.category, sold: sold30 }, [asc(sql`(${available})::float / greatest(${t.inventory.reorderPoint}, 1)`), t.products.name]))
    .limit(query.pageSize)
    .offset(offset(query))
  const [count] = await db.select({ value: countAll }).from(t.products).innerJoin(t.inventory, eq(t.inventory.productId, t.products.id)).where(filter)
  return pageOf(rows, count?.value ?? 0, query)
}

export async function getInventoryItem(db: Database, productIdOrSku: string): Promise<InventoryRecord | null> {
  const [row] = await base(db)
    .where(or(eq(t.products.id, productIdOrSku), eq(t.products.sku, productIdOrSku)))
    .limit(1)
  return row ?? null
}

export async function lowStockItems(db: Database, options: { category?: string | null; limit?: number } = {}): Promise<InventoryRecord[]> {
  return base(db)
    .where(and(inArray(stockState, ["low", "out"]), options.category ? ilike(t.products.category, options.category) : undefined))
    .orderBy(asc(sql`(${available})::float / greatest(${t.inventory.reorderPoint}, 1)`))
    .limit(options.limit ?? 50)
}

export interface ProductPerformance {
  id: string
  sku: string
  name: string
  category: string
  unitsSold: number
  revenueCents: number
  marginCents: number
  orders: number
  available: number
}

/** Best sellers by revenue in a window (orders that were not cancelled or failed). */
export async function topProducts(db: Database, from: Date, to: Date, limit: number, productIds?: string[]): Promise<ProductPerformance[]> {
  const revenue = sql<number>`coalesce(sum(${t.orderItems.quantity} * ${t.orderItems.unitPriceCents}), 0)::int`
  return db
    .select({
      id: t.products.id,
      sku: t.products.sku,
      name: t.products.name,
      category: t.products.category,
      unitsSold: sql<number>`coalesce(sum(${t.orderItems.quantity}), 0)::int`,
      revenueCents: revenue,
      marginCents: sql<number>`coalesce(sum(${t.orderItems.quantity} * (${t.orderItems.unitPriceCents} - ${t.products.costCents})), 0)::int`,
      orders: sql<number>`count(distinct ${t.orders.id})::int`,
      available: sql<number>`max(${t.inventory.onHand} - ${t.inventory.reserved})::int`,
    })
    .from(t.orderItems)
    .innerJoin(t.orders, eq(t.orders.id, t.orderItems.orderId))
    .innerJoin(t.products, eq(t.products.id, t.orderItems.productId))
    .innerJoin(t.inventory, eq(t.inventory.productId, t.products.id))
    .where(
      and(
        inArray(t.orders.status, ["processing", "shipped", "delivered"]),
        sql`${t.orders.createdAt} >= ${from}`,
        sql`${t.orders.createdAt} <= ${to}`,
        productIds?.length ? inArray(t.products.id, productIds) : undefined
      )
    )
    .groupBy(t.products.id, t.products.sku, t.products.name, t.products.category)
    .orderBy(desc(revenue))
    .limit(limit)
}

export async function productCategories(db: Database): Promise<string[]> {
  const rows = await db.selectDistinct({ category: t.products.category }).from(t.products).orderBy(t.products.category)
  return rows.map((row) => row.category)
}
