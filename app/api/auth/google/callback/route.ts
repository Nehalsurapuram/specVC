import { NextResponse } from "next/server"

import { publicHandler } from "@/lib/api/http"
import { writeAudit } from "@/lib/audit"
import { completeGoogleFlow, GOOGLE_FLOW_COOKIE, GoogleSignInError, googleConfig, googleRedirectUri, userForGoogleIdentity } from "@/lib/auth/google"
import { hitRateLimit } from "@/lib/auth/rate-limit"
import { safeNext } from "@/lib/auth/safe-next"
import { startSession } from "@/lib/auth/sign-in"
import { getDb } from "@/lib/db"
import { errorFields, logEvent } from "@/lib/observability/log"

/** Google redirects here. Every failure goes back to the sign-in page with a short code, never details. */
export const GET = publicHandler(async (request) => {
  const url = new URL(request.url)
  const back = (code: string) => {
    const response = NextResponse.redirect(new URL(`/sign-in?error=google_${code}`, url))
    response.cookies.delete({ name: GOOGLE_FLOW_COOKIE, path: "/api/auth/google" })
    return response
  }
  const config = googleConfig()
  if (!config) return back("unavailable")
  const db = await getDb()
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local"
  if (await hitRateLimit(db, `google:${ip}`, 20, 10 * 60_000)) return back("rate_limited")

  const flowCookie = request.headers
    .get("cookie")
    ?.split(";")
    .map((part) => part.trim())
    .find((part) => part.startsWith(`${GOOGLE_FLOW_COOKIE}=`))
    ?.slice(GOOGLE_FLOW_COOKIE.length + 1)
  try {
    const { identity, next } = await completeGoogleFlow(
      config,
      googleRedirectUri(url.origin),
      { code: url.searchParams.get("code"), state: url.searchParams.get("state"), error: url.searchParams.get("error") },
      flowCookie
    )
    const user = await userForGoogleIdentity(db, identity)
    const session = await startSession(db, user, "google")
    const response = NextResponse.redirect(new URL(safeNext(next), url))
    response.cookies.set(session)
    response.cookies.delete({ name: GOOGLE_FLOW_COOKIE, path: "/api/auth/google" })
    return response
  } catch (error) {
    if (error instanceof GoogleSignInError) {
      if (error.code !== "cancelled") {
        await writeAudit(db, { source: "ui", action: "auth.sign_in", status: "failure", permissionDecision: "not_required", params: { method: "google", reason: error.code } })
      }
      return back(error.code)
    }
    logEvent("error", "auth.google_failed", errorFields(error))
    return back("failed")
  }
})
