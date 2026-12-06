import { and, eq } from "drizzle-orm"
import { z } from "zod"

import { ApiError, json, publicHandler, readJson } from "@/lib/api/http"
import { demoLoginEnabled, startSession } from "@/lib/auth/sign-in"
import { getDb } from "@/lib/db"
import * as t from "@/lib/db/schema"

/** One-click sign-in as a seeded demo account. Off when DEMO_LOGIN_ENABLED=false. */
const DEMO_ACCOUNTS = { admin: "usr_admin", manager: "usr_manager", viewer: "usr_viewer" } as const
const Body = z.object({ role: z.enum(["admin", "manager", "viewer"]) })

export const POST = publicHandler(async (request) => {
  if (!demoLoginEnabled()) throw new ApiError(404, "not_found", "Demo sign-in is turned off.")
  const { role } = await readJson(request, Body)
  const db = await getDb()
  const [user] = await db
    .select({ id: t.users.id, roleId: t.users.roleId })
    .from(t.users)
    .where(and(eq(t.users.id, DEMO_ACCOUNTS[role]), eq(t.users.status, "active")))
    .limit(1)
  if (!user) throw new ApiError(404, "not_found", "The demo account is missing. Run npm run db:seed.")
  await startSession(db, user, "demo")
  return json({ ok: true })
})
