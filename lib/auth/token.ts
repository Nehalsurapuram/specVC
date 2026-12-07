import { jwtVerify, SignJWT } from "jose"

/**
 * Session tokens: an HS256 JWT in an HttpOnly cookie. The token names the user
 * only; role and permissions are read from the database on every request, so a
 * role change or a suspension takes effect at once.
 *
 * This file has no Node-only imports, so proxy.ts can verify tokens too.
 */
export const SESSION_COOKIE = "wio_session"
export const SESSION_TTL_SECONDS = 12 * 60 * 60

const DEV_SECRET = "webintentos-development-secret-do-not-use-in-production"

function secretKey(): Uint8Array {
  const secret = process.env.AUTH_SECRET
  if (secret && secret.length >= 32) return new TextEncoder().encode(secret)
  // Any production server, hosted or local: the development secret is public, so tokens signed with it could be forged.
  if (process.env.NODE_ENV === "production") {
    throw new Error("AUTH_SECRET must be set to at least 32 characters in production.")
  }
  return new TextEncoder().encode(secret && secret.length > 0 ? secret.padEnd(32, "·") : DEV_SECRET)
}

export async function signSession(userId: string): Promise<string> {
  return new SignJWT({})
    .setProtectedHeader({ alg: "HS256" })
    .setSubject(userId)
    .setIssuedAt()
    .setIssuer("webintentos")
    .setExpirationTime(`${SESSION_TTL_SECONDS}s`)
    .sign(secretKey())
}

/** The user id in a valid, unexpired token, or null. */
export async function verifySession(token: string | undefined): Promise<string | null> {
  if (!token) return null
  try {
    const { payload } = await jwtVerify(token, secretKey(), { issuer: "webintentos", algorithms: ["HS256"] })
    return typeof payload.sub === "string" ? payload.sub : null
  } catch {
    return null
  }
}

export function sessionCookie(token: string) {
  return {
    name: SESSION_COOKIE,
    value: token,
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: SESSION_TTL_SECONDS,
  }
}

/**
 * A short-lived signed value for a multi-request flow (the Google sign-in round trip). The audience
 * keeps it from ever being accepted as a session token, and vice versa.
 */
export async function signFlowToken(claims: Record<string, string>, audience: string, ttlSeconds: number): Promise<string> {
  return new SignJWT(claims).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setIssuer("webintentos").setAudience(audience).setExpirationTime(`${ttlSeconds}s`).sign(secretKey())
}

export async function verifyFlowToken(token: string | undefined, audience: string): Promise<Record<string, unknown> | null> {
  if (!token) return null
  try {
    const { payload } = await jwtVerify(token, secretKey(), { issuer: "webintentos", audience, algorithms: ["HS256"] })
    return payload as Record<string, unknown>
  } catch {
    return null
  }
}
