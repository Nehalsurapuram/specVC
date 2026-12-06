import { and, desc, eq, inArray, type SQL } from "drizzle-orm"
import { alias } from "drizzle-orm/pg-core"

import type { Database } from "@/lib/db/client"
import * as t from "@/lib/db/schema"

import { allowed, countAll, filterValues, offset, orderBy, pageOf, type ListResult, type ParsedListQuery } from "./common"

const creator = alias(t.users, "creator")

const columns = {
  id: t.tasks.id,
  title: t.tasks.title,
  description: t.tasks.description,
  type: t.tasks.type,
  status: t.tasks.status,
  priority: t.tasks.priority,
  productId: t.tasks.productId,
  productName: t.products.name,
  sku: t.products.sku,
  quantity: t.tasks.quantity,
  createdBy: t.tasks.createdBy,
  createdByName: creator.name,
  workflowId: t.tasks.workflowId,
  dueAt: t.tasks.dueAt,
  createdAt: t.tasks.createdAt,
  updatedAt: t.tasks.updatedAt,
}

export type TaskRecord = {
  id: string
  title: string
  description: string | null
  type: string
  status: string
  priority: string
  productId: string | null
  productName: string | null
  sku: string | null
  quantity: number | null
  createdBy: string
  createdByName: string
  workflowId: string | null
  dueAt: Date | null
  createdAt: Date
  updatedAt: Date
}

function where(query: ParsedListQuery): SQL | undefined {
  const status = allowed(filterValues(query, "status"), t.TASK_STATUSES)
  const type = allowed(filterValues(query, "type"), t.TASK_TYPES)
  const workflow = filterValues(query, "workflow")[0]
  return and(status.length ? inArray(t.tasks.status, status) : undefined, type.length ? inArray(t.tasks.type, type) : undefined, workflow ? eq(t.tasks.workflowId, workflow) : undefined)
}

function base(db: Database) {
  return db.select(columns).from(t.tasks).innerJoin(creator, eq(creator.id, t.tasks.createdBy)).leftJoin(t.products, eq(t.products.id, t.tasks.productId))
}

export async function listTasks(db: Database, query: ParsedListQuery): Promise<ListResult<TaskRecord>> {
  const filter = where(query)
  const rows = await base(db)
    .where(filter)
    .orderBy(...orderBy(query, { createdAt: t.tasks.createdAt, dueAt: t.tasks.dueAt, status: t.tasks.status }, [desc(t.tasks.createdAt)]))
    .limit(query.pageSize)
    .offset(offset(query))
  const [count] = await db.select({ value: countAll }).from(t.tasks).where(filter)
  return pageOf(rows, count?.value ?? 0, query)
}

export async function getTask(db: Database, id: string): Promise<TaskRecord | null> {
  const [row] = await base(db).where(eq(t.tasks.id, id)).limit(1)
  return row ?? null
}
