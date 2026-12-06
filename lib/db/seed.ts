import bcrypt from "bcryptjs"
import { count, sql } from "drizzle-orm"

import { PERMISSIONS, ROLE_GRANTS, ROLES, type Permission } from "@/lib/auth/permissions"

import type { Database } from "./client"
import * as t from "./schema"
import { DEMO_USERS, generateSeedData } from "./seed-data"

/** The password of every seeded account. Override with DEMO_USER_PASSWORD. */
export function demoPassword(): string {
  return process.env.DEMO_USER_PASSWORD || "WebIntentOS!2026"
}

async function insertChunks<T extends Record<string, unknown>>(db: Database, table: Parameters<Database["insert"]>[0], rows: T[], size = 400) {
  for (let start = 0; start < rows.length; start += size) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    await db.insert(table).values(rows.slice(start, start + size) as any)
  }
}

/** Roles, permissions and the role grants: the RBAC catalog. Safe to run again. */
export async function seedAccessControl(db: Database): Promise<void> {
  await db
    .insert(t.roles)
    .values(ROLES.map((role) => ({ id: role.id, name: role.name, description: role.description, rank: role.rank })))
    .onConflictDoNothing()
  await db
    .insert(t.permissions)
    .values(
      (Object.entries(PERMISSIONS) as [Permission, string][]).map(([id, description]) => {
        const [resource, action] = id.split(":") as [string, string]
        return { id, resource, action, description }
      })
    )
    .onConflictDoNothing()
  for (const role of ROLES) {
    await db
      .insert(t.rolePermissions)
      .values(ROLE_GRANTS[role.id].map((permissionId) => ({ roleId: role.id, permissionId })))
      .onConflictDoNothing()
  }
}

async function seedUsers(db: Database, now: Date): Promise<void> {
  const passwordHash = await bcrypt.hash(demoPassword(), 10)
  await db
    .insert(t.users)
    .values(DEMO_USERS.map((user) => ({ ...user, passwordHash, status: "active", createdAt: new Date(now.getTime() - 400 * 86_400_000), updatedAt: now })))
    .onConflictDoNothing()
}

async function seedBusinessData(db: Database, now: Date): Promise<void> {
  const data = generateSeedData(now)
  await insertChunks(db, t.customers, data.customers)
  await insertChunks(db, t.products, data.products)
  await insertChunks(db, t.inventory, data.inventory)
  await insertChunks(db, t.orders, data.orders)
  await insertChunks(db, t.orderItems, data.orderItems, 800)
  await insertChunks(db, t.transactions, data.transactions)
  await insertChunks(db, t.supportTickets, data.tickets)
  await insertChunks(db, t.tasks, data.tasks)
}

/** Seeds an empty database: access control, demo users and the business dataset. */
export async function seedDatabase(db: Database, now: Date = new Date()): Promise<void> {
  await seedAccessControl(db)
  await seedUsers(db, now)
  await seedBusinessData(db, now)
}

export async function isSeeded(db: Database): Promise<boolean> {
  const [row] = await db.select({ value: count() }).from(t.users)
  return (row?.value ?? 0) > 0
}

export async function seedIfEmpty(db: Database, now: Date = new Date()): Promise<boolean> {
  if (await isSeeded(db)) return false
  await seedDatabase(db, now)
  return true
}

/**
 * Replaces the business dataset with a fresh one anchored at `now`, so date
 * filters such as "the last seven days" keep finding records. Users, roles,
 * workflows and the audit trail are kept; tasks and reports created by
 * workflows are removed with the data they referred to.
 */
export async function reseedBusinessData(db: Database, now: Date = new Date()): Promise<void> {
  await db.execute(sql`TRUNCATE TABLE ${t.tasks}, ${t.reports}, ${t.supportTickets}, ${t.transactions}, ${t.orderItems}, ${t.orders}, ${t.inventory}, ${t.products}, ${t.customers}`)
  await seedBusinessData(db, now)
}
