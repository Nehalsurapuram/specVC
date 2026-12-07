import { z } from "zod"

import { ApiError, json, publicHandler, readJson } from "@/lib/api/http"
import { writeAudit } from "@/lib/audit"
import { clearRateLimit, hitRateLimit } from "@/lib/auth/rate-limit"
import { checkPassword, startSession } from "@/lib/auth/sign-in"
import { getDb } from "@/lib/db"

const Body = z.object({ email: z.email().max(254), password: z.string().min(1).max(200) })

export const POST = publicHandler(async (request) => {
  const { email, password } = await readJson(request, Body)
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local"
  const key = `${ip}:${email.toLowerCase()}`
  const db = await getDb()
  // Per address and account, plus per account alone: the forwarded address can be forged where no proxy overwrites it.
  if ((await hitRateLimit(db, key, 8, 10 * 60_000)) || (await hitRateLimit(db, `account:${email.toLowerCase()}`, 20, 10 * 60_000))) throw new ApiError(429, "rate_limited", "Too many attempts. Wait a few minutes and try again.")
  const user = await checkPassword(db, email, password)
  if (!user) {
    await writeAudit(db, { source: "ui", action: "auth.sign_in", status: "failure", permissionDecision: "not_required", params: { method: "password", email } })
    throw new ApiError(401, "invalid_credentials", "That email and password do not match an active account.")
  }
  await clearRateLimit(db, key)
  await startSession(db, user, "password")
  return json({ ok: true })
})
