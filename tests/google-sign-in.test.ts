import { createHash } from "node:crypto"

import { eq, sql } from "drizzle-orm"
import { exportJWK, generateKeyPair, createLocalJWKSet, SignJWT, type JWTVerifyGetKey } from "jose"
import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { completeGoogleFlow, GoogleSignInError, startGoogleFlow, userForGoogleIdentity, type GoogleConfig } from "@/lib/auth/google"
import { checkPassword } from "@/lib/auth/sign-in"
import { verifyFlowToken, verifySession } from "@/lib/auth/token"
import type { DatabaseHandle } from "@/lib/db/client"
import * as t from "@/lib/db/schema"
import { createTestDatabase } from "@/lib/db/testing"

const config: GoogleConfig = { clientId: "test-client.apps.googleusercontent.com", clientSecret: "test-secret" }
const redirectUri = "https://app.example/api/auth/google/callback"

let handle: DatabaseHandle
let keys: JWTVerifyGetKey
let privateKey: CryptoKey

beforeAll(async () => {
  handle = await createTestDatabase()
  const pair = await generateKeyPair("RS256", { extractable: true })
  privateKey = pair.privateKey
  keys = createLocalJWKSet({ keys: [{ ...(await exportJWK(pair.publicKey)), kid: "k1", alg: "RS256" }] })
}, 120_000)

afterAll(async () => {
  await handle?.close()
})

/** A started flow: Google's state and nonce for it, and the cookie the browser holds. */
async function started(next = "/orders?status=pending") {
  const flow = await startGoogleFlow(config, redirectUri, next)
  const url = new URL(flow.url)
  return { flow, state: url.searchParams.get("state")!, nonce: url.searchParams.get("nonce")!, url }
}

function idToken(claims: Record<string, unknown>, { issuer = "https://accounts.google.com", audience = config.clientId } = {}) {
  return new SignJWT({ email_verified: true, ...claims })
    .setProtectedHeader({ alg: "RS256", kid: "k1" })
    .setIssuer(issuer)
    .setAudience(audience)
    .setSubject("1234567890")
    .setIssuedAt()
    .setExpirationTime("5m")
    .sign(privateKey)
}

function tokenEndpoint(token: string | null, seen?: URLSearchParams[]): typeof fetch {
  return (async (_url: string | URL | Request, init?: RequestInit) => {
    seen?.push(new URLSearchParams(String(init?.body)))
    return new Response(JSON.stringify(token ? { id_token: token } : { error: "invalid_grant" }), { status: token ? 200 : 400 })
  }) as typeof fetch
}

const codeOf = async (promise: Promise<unknown>) => {
  try {
    await promise
    return "ok"
  } catch (error) {
    return error instanceof GoogleSignInError ? error.code : `unexpected: ${String(error)}`
  }
}

describe("starting Google sign-in", () => {
  it("sends Google a PKCE challenge, state and nonce, and keeps the secrets in a signed cookie", async () => {
    const { flow, url, state, nonce } = await started()
    expect(url.origin + url.pathname).toBe("https://accounts.google.com/o/oauth2/v2/auth")
    expect(url.searchParams.get("client_id")).toBe(config.clientId)
    expect(url.searchParams.get("redirect_uri")).toBe(redirectUri)
    expect(url.searchParams.get("scope")).toBe("openid email profile")
    expect(url.searchParams.get("code_challenge_method")).toBe("S256")
    expect(flow.url).not.toContain(config.clientSecret)
    const cookie = await verifyFlowToken(flow.cookie, "google-sign-in")
    expect(cookie).toMatchObject({ state, nonce, next: "/orders?status=pending" })
    expect(url.searchParams.get("code_challenge")).toBe(createHash("sha256").update(String(cookie!.verifier)).digest("base64url"))
    // The flow cookie is never accepted as a session.
    expect(await verifySession(flow.cookie)).toBeNull()
  })
})

describe("Google's answer", () => {
  it("returns the verified identity and sends the verifier and secret only to Google's token endpoint", async () => {
    const { flow, state, nonce } = await started()
    const seen: URLSearchParams[] = []
    const result = await completeGoogleFlow(config, redirectUri, { code: "auth-code", state, error: null }, flow.cookie, {
      fetch: tokenEndpoint(await idToken({ nonce, email: "Someone@Example.com", name: "Some One" }), seen),
      keys,
    })
    expect(result).toEqual({ identity: { sub: "1234567890", email: "someone@example.com", name: "Some One" }, next: "/orders?status=pending" })
    const cookie = await verifyFlowToken(flow.cookie, "google-sign-in")
    expect(seen[0].get("code_verifier")).toBe(cookie!.verifier)
    expect(seen[0].get("client_secret")).toBe(config.clientSecret)
    expect(seen[0].get("redirect_uri")).toBe(redirectUri)
  })

  it("refuses every way the round trip can be wrong", async () => {
    const { flow, state, nonce } = await started()
    const good = await idToken({ nonce, email: "a@example.com" })
    const params = { code: "c", state, error: null }
    const deps = (token: string | null) => ({ fetch: tokenEndpoint(token), keys })

    expect(await codeOf(completeGoogleFlow(config, redirectUri, { ...params, error: "access_denied" }, flow.cookie, deps(good)))).toBe("cancelled")
    expect(await codeOf(completeGoogleFlow(config, redirectUri, params, undefined, deps(good)))).toBe("expired")
    expect(await codeOf(completeGoogleFlow(config, redirectUri, params, "forged.cookie.value", deps(good)))).toBe("expired")
    expect(await codeOf(completeGoogleFlow(config, redirectUri, { ...params, state: "attacker-state" }, flow.cookie, deps(good)))).toBe("state_mismatch")
    expect(await codeOf(completeGoogleFlow(config, redirectUri, params, flow.cookie, deps(null)))).toBe("exchange_failed")
    expect(await codeOf(completeGoogleFlow(config, redirectUri, params, flow.cookie, deps(await idToken({ nonce, email: "a@example.com" }, { audience: "another-app" }))))).toBe("invalid_token")
    expect(await codeOf(completeGoogleFlow(config, redirectUri, params, flow.cookie, deps(await idToken({ nonce, email: "a@example.com" }, { issuer: "https://evil.example" }))))).toBe("invalid_token")
    expect(await codeOf(completeGoogleFlow(config, redirectUri, params, flow.cookie, deps(await idToken({ nonce: "replayed", email: "a@example.com" }))))).toBe("invalid_token")
    expect(await codeOf(completeGoogleFlow(config, redirectUri, params, flow.cookie, deps(await idToken({ nonce, email: "a@example.com", email_verified: false }))))).toBe("email_unverified")
    // A token signed by anyone but Google (a different key) is refused.
    const other = await generateKeyPair("RS256")
    const forged = await new SignJWT({ nonce, email: "a@example.com", email_verified: true }).setProtectedHeader({ alg: "RS256", kid: "k1" }).setIssuer("https://accounts.google.com").setAudience(config.clientId).setSubject("1").setIssuedAt().setExpirationTime("5m").sign(other.privateKey)
    expect(await codeOf(completeGoogleFlow(config, redirectUri, params, flow.cookie, deps(forged)))).toBe("invalid_token")
  })
})

describe("matching a Google identity to a user", () => {
  it("signs an existing user in with their own role, whatever the case of the email", async () => {
    const user = await userForGoogleIdentity(handle.db, { sub: "1", email: "admin@webintentos.example", name: "Anyone" })
    expect(user).toEqual({ id: "usr_admin", roleId: "admin", created: false })
  })

  it("creates a new address as a Viewer once, with no usable password", async () => {
    const identity = { sub: "2", email: "new.person@gmail.com", name: "New Person" }
    const [first, second] = await Promise.all([userForGoogleIdentity(handle.db, identity), userForGoogleIdentity(handle.db, identity)])
    expect(first.id).toBe(second.id)
    expect([first.created, second.created].filter(Boolean)).toHaveLength(1)
    const rows = await handle.db.select().from(t.users).where(eq(sql`lower(${t.users.email})`, identity.email))
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ roleId: "viewer", status: "active", name: "New Person" })
    expect(await checkPassword(handle.db, identity.email, "")).toBeNull()
    const audit = await handle.db.select().from(t.auditLogs).where(eq(t.auditLogs.userId, first.id))
    expect(audit.some((row) => row.action === "user.created")).toBe(true)
  })

  it("refuses new addresses when sign-up is off, and disabled accounts always", async () => {
    expect(await codeOf(userForGoogleIdentity(handle.db, { sub: "3", email: "stranger@gmail.com", name: null }, null))).toBe("not_allowed")
    await handle.db.update(t.users).set({ status: "disabled" }).where(eq(t.users.id, "usr_loconnor"))
    const [disabled] = await handle.db.select().from(t.users).where(eq(t.users.id, "usr_loconnor"))
    expect(await codeOf(userForGoogleIdentity(handle.db, { sub: "4", email: disabled.email, name: null }))).toBe("disabled")
  })
})
