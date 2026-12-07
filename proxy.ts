import { NextResponse, type NextRequest } from "next/server"

import { SESSION_COOKIE, verifySession } from "@/lib/auth/token"

/**
 * Route protection (Next.js 16 proxy, formerly middleware). It only answers
 * "is there a valid session?": pages redirect to sign-in, API routes get 401.
 * Authorization (roles and permissions) is checked again by every route
 * handler and tool on the server; this is the first gate, not the only one.
 */
const PUBLIC_PAGES = new Set(["/", "/sign-in", "/forbidden"])

export async function proxy(request: NextRequest) {
  const { pathname, search } = request.nextUrl
  if (PUBLIC_PAGES.has(pathname) || pathname.startsWith("/api/auth/") || pathname === "/api/health") return NextResponse.next()

  const userId = await verifySession(request.cookies.get(SESSION_COOKIE)?.value)
  if (userId) return NextResponse.next()

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: { code: "unauthenticated", message: "Sign in to continue." } }, { status: 401 })
  }
  const url = request.nextUrl.clone()
  url.pathname = "/sign-in"
  url.search = `?next=${encodeURIComponent(pathname + search)}`
  return NextResponse.redirect(url)
}

export const config = {
  // Everything except Next's own assets and the icon.
  matcher: ["/((?!_next/static|_next/image|favicon.ico|icon.svg|robots.txt).*)"],
}
