import { and, eq } from "drizzle-orm"

import type { Database } from "@/lib/db/client"
import * as t from "@/lib/db/schema"
import type { Actor } from "@/lib/tools/types"

import { isPermission, type Permission } from "./permissions"

/** Loads an active user with the permissions their role holds today. Null for unknown or suspended users. */
export async function loadActor(db: Database, userId: string): Promise<Actor | null> {
  const [user] = await db
    .select({ id: t.users.id, name: t.users.name, email: t.users.email, role: t.users.roleId, status: t.users.status })
    .from(t.users)
    .where(and(eq(t.users.id, userId), eq(t.users.status, "active")))
    .limit(1)
  if (!user) return null
  const grants = await db.select({ id: t.rolePermissions.permissionId }).from(t.rolePermissions).where(eq(t.rolePermissions.roleId, user.role))
  const permissions = new Set<Permission>(grants.map((grant) => grant.id).filter(isPermission))
  return { id: user.id, name: user.name, email: user.email, role: user.role as Actor["role"], permissions }
}

export function can(actor: Actor, permission: Permission): boolean {
  return actor.permissions.has(permission)
}

export function missingPermissions(actor: Actor, required: readonly Permission[]): Permission[] {
  return required.filter((permission) => !actor.permissions.has(permission))
}
