import { and, asc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm"

import type { Database } from "@/lib/db/client"
import * as t from "@/lib/db/schema"

import { allowed, countAll, filterValues, likeTerm, offset, orderBy, pageOf, type ListResult, type ParsedListQuery } from "./common"

const columns = {
  id: t.users.id,
  name: t.users.name,
  email: t.users.email,
  title: t.users.title,
  role: t.users.roleId,
  status: t.users.status,
  lastLoginAt: t.users.lastLoginAt,
  createdAt: t.users.createdAt,
  workflows: sql<number>`(select count(*)::int from ${t.workflows} where ${t.workflows.userId} = ${t.users.id})`,
}

export type UserRecord = {
  id: string
  name: string
  email: string
  title: string | null
  role: string
  status: string
  lastLoginAt: Date | null
  createdAt: Date
  workflows: number
}

function where(query: ParsedListQuery): SQL | undefined {
  const role = allowed(filterValues(query, "role"), t.ROLE_IDS)
  const status = allowed(filterValues(query, "status"), t.USER_STATUSES)
  const term = query.search?.trim() ? likeTerm(query.search) : null
  return and(role.length ? inArray(t.users.roleId, role) : undefined, status.length ? inArray(t.users.status, status) : undefined, term ? or(ilike(t.users.name, term), ilike(t.users.email, term)) : undefined)
}

export async function listUsers(db: Database, query: ParsedListQuery): Promise<ListResult<UserRecord>> {
  const filter = where(query)
  const rows = await db
    .select(columns)
    .from(t.users)
    .where(filter)
    .orderBy(...orderBy(query, { name: t.users.name, role: t.users.roleId, lastLoginAt: t.users.lastLoginAt }, [asc(sql`case ${t.users.roleId} when 'admin' then 1 when 'manager' then 2 else 3 end`), asc(t.users.name)]))
    .limit(query.pageSize)
    .offset(offset(query))
  const [count] = await db.select({ value: countAll }).from(t.users).where(filter)
  return pageOf(rows, count?.value ?? 0, query)
}

export async function getUser(db: Database, id: string): Promise<UserRecord | null> {
  const [row] = await db.select(columns).from(t.users).where(eq(t.users.id, id)).limit(1)
  return row ?? null
}

export async function roleMatrix(db: Database) {
  const roles = await db.select().from(t.roles).orderBy(sql`${t.roles.rank} desc`)
  const permissions = await db.select().from(t.permissions).orderBy(t.permissions.resource, t.permissions.action)
  const grants = await db.select({ roleId: t.rolePermissions.roleId, permissionId: t.rolePermissions.permissionId }).from(t.rolePermissions)
  const counts = await db.select({ role: t.users.roleId, count: countAll }).from(t.users).where(and(eq(t.users.status, "active"))).groupBy(t.users.roleId)
  return {
    roles: roles.map((role) => ({ ...role, members: counts.find((count) => count.role === role.id)?.count ?? 0 })),
    permissions,
    grants: grants.map((grant) => `${grant.roleId}|${grant.permissionId}`),
  }
}
