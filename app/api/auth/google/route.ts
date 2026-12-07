import { NextResponse } from "next/server"

import { publicHandler } from "@/lib/api/http"
import { GOOGLE_FLOW_COOKIE, googleConfig, googleRedirectUri, startGoogleFlow } from "@/lib/auth/google"
import { safeNext } from "@/lib/auth/safe-next"

/** Starts "Continue with Google": remembers this attempt in a signed cookie and sends the browser to Google. */
export const GET = publicHandler(async (request) => {
  const config = googleConfig()
  const url = new URL(request.url)
  if (!config) return NextResponse.redirect(new URL("/sign-in?error=google_unavailable", url))
  const next = safeNext(url.searchParams.get("next") ?? undefined)
  const flow = await startGoogleFlow(config, googleRedirectUri(url.origin), next)
  const response = NextResponse.redirect(flow.url)
  response.cookies.set({
    name: GOOGLE_FLOW_COOKIE,
    value: flow.cookie,
    httpOnly: true,
    // Lax: the cookie must come back on Google's top-level redirect to the callback.
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/api/auth/google",
    maxAge: flow.maxAge,
  })
  return response
})
