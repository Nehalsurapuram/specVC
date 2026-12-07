import "server-only"

import bcrypt from "bcryptjs"
import { eq, sql } from "drizzle-orm"
import { cookies } from "next/headers"

import { writeAudit } from "@/lib/audit"
import type { Database } from "@/lib/db"
import * as t from "@/lib/db/schema"

import { SESSION_COOKIE, sessionCookie, signSession } from "./token"

export async function startSession(db: Database, user: { id: string; roleId: string }, method: "password" | "demo" | "google") {
  const store = await cookies()
  const cookie = sessionCookie(await signSession(user.id))
  store.set(cookie)
  await db.update(t.users).set({ lastLoginAt: new Date() }).where(eq(t.users.id, user.id))
  await writeAudit(db, {
    actor: { id: user.id, role: user.roleId as "admin" },
    source: "ui",
    action: "auth.sign_in",
    status: "success",
    permissionDecision: "not_required",
    params: { method },
  })
  /** Returned for handlers that answer with their own response object (a redirect). */
  return cookie
}

export async function endSession() {
  const store = await cookies()
  store.delete(SESSION_COOKIE)
}

let DUMMY_HASH: string | undefined

/** Checks an email and password. Runs bcrypt even for unknown emails, so timing does not reveal which accounts exist. */
export async function checkPassword(db: Database, email: string, password: string) {
  const [user] = await db
    .select({ id: t.users.id, roleId: t.users.roleId, status: t.users.status, passwordHash: t.users.passwordHash })
    .from(t.users)
    .where(eq(sql`lower(${t.users.email})`, email.trim().toLowerCase()))
    .limit(1)
  const hash = user?.passwordHash ?? (DUMMY_HASH ??= await bcrypt.hash("not-a-real-password", 10))
  const ok = await bcrypt.compare(password, hash)
  if (!user || !ok || user.status !== "active") return null
  return user
}

/** The seeded accounts behind the one-click demo buttons. */
export const DEMO_ACCOUNTS = { admin: "usr_admin", manager: "usr_manager", viewer: "usr_viewer" } as const

/** Demo one-click sign-in (sign-in page buttons). On unless DEMO_LOGIN_ENABLED=false. */
export function demoLoginEnabled() {
  return process.env.DEMO_LOGIN_ENABLED !== "false"
}
