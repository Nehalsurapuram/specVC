import "server-only"

import { createHash, randomBytes } from "node:crypto"

import bcrypt from "bcryptjs"
import { eq, sql } from "drizzle-orm"
import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose"

import { writeAudit } from "@/lib/audit"
import type { Database } from "@/lib/db"
import * as t from "@/lib/db/schema"
import { newId } from "@/lib/queries/common"

import { signFlowToken, verifyFlowToken } from "./token"

/**
 * "Continue with Google": OpenID Connect authorization-code flow with PKCE.
 *
 * 1. /api/auth/google        creates state, nonce and a PKCE verifier, keeps them in a short-lived
 *                            signed HttpOnly cookie and redirects to Google.
 * 2. /api/auth/google/callback checks the state against that cookie, exchanges the code (with the
 *                            client secret and the verifier) on the server, and verifies the ID token:
 *                            Google's signature, issuer, audience, expiry, nonce and a verified email.
 * 3. The verified email is matched to a user. An existing active user signs in with their own role;
 *    a new email gets a Viewer account (GOOGLE_NEW_USER_ROLE=none refuses instead). Nothing from
 *    Google decides a role, and the client secret never reaches the browser.
 */

export const GOOGLE_FLOW_COOKIE = "wio_google_flow"
const FLOW_AUDIENCE = "google-sign-in"
const FLOW_TTL_SECONDS = 10 * 60
const GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"
const GOOGLE_ISSUERS = ["https://accounts.google.com", "accounts.google.com"]

export interface GoogleConfig {
  clientId: string
  clientSecret: string
}

/** Both values come from the server environment; the button is hidden unless both are set. */
export function googleConfig(): GoogleConfig | null {
  const clientId = process.env.GOOGLE_CLIENT_ID?.trim()
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET?.trim()
  return clientId && clientSecret ? { clientId, clientSecret } : null
}

/** What a first-time Google user becomes. Only "viewer" (default) or "none": a stranger never gets more. */
export function newGoogleUserRole(): "viewer" | null {
  return process.env.GOOGLE_NEW_USER_ROLE?.trim().toLowerCase() === "none" ? null : "viewer"
}

/** The callback URL registered with Google. APP_URL pins it when the app sits behind another host name. */
export function googleRedirectUri(requestOrigin: string): string {
  const base = process.env.APP_URL?.trim().replace(/\/$/, "") || requestOrigin
  return `${base}/api/auth/google/callback`
}

const base64url = (bytes: Buffer) => bytes.toString("base64url")

/** Step 1: the Google URL to send the browser to, and the signed cookie value that remembers this attempt. */
export async function startGoogleFlow(config: GoogleConfig, redirectUri: string, next: string) {
  const state = base64url(randomBytes(24))
  const nonce = base64url(randomBytes(24))
  const verifier = base64url(randomBytes(48))
  const challenge = base64url(createHash("sha256").update(verifier).digest())
  const url = new URL(GOOGLE_AUTH_URL)
  url.search = new URLSearchParams({
    client_id: config.clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: "openid email profile",
    state,
    nonce,
    code_challenge: challenge,
    code_challenge_method: "S256",
    prompt: "select_account",
  }).toString()
  const cookie = await signFlowToken({ state, nonce, verifier, next }, FLOW_AUDIENCE, FLOW_TTL_SECONDS)
  return { url: url.toString(), cookie, maxAge: FLOW_TTL_SECONDS }
}

export class GoogleSignInError extends Error {
  constructor(
    readonly code: "cancelled" | "expired" | "state_mismatch" | "exchange_failed" | "invalid_token" | "email_unverified" | "not_allowed" | "disabled",
    message: string
  ) {
    super(message)
    this.name = "GoogleSignInError"
  }
}

export interface GoogleIdentity {
  sub: string
  email: string
  name: string | null
}

export interface CallbackDeps {
  fetch?: typeof fetch
  /** Google's signing keys; replaced in tests. */
  keys?: JWTVerifyGetKey
}

let googleKeys: JWTVerifyGetKey | undefined
const defaultKeys = () => (googleKeys ??= createRemoteJWKSet(new URL("https://www.googleapis.com/oauth2/v3/certs")))

/** Step 2: validates the round trip and returns the verified identity and where to go next. */
export async function completeGoogleFlow(
  config: GoogleConfig,
  redirectUri: string,
  params: { code: string | null; state: string | null; error: string | null },
  flowCookie: string | undefined,
  deps: CallbackDeps = {}
): Promise<{ identity: GoogleIdentity; next: string }> {
  if (params.error) throw new GoogleSignInError("cancelled", "Google sign-in was cancelled.")
  const flow = await verifyFlowToken(flowCookie, FLOW_AUDIENCE)
  if (!flow) throw new GoogleSignInError("expired", "The Google sign-in took too long or was started in another browser. Try again.")
  if (!params.state || !params.code || params.state !== flow.state) throw new GoogleSignInError("state_mismatch", "The Google sign-in response did not match this browser's request.")

  const response = await (deps.fetch ?? fetch)(GOOGLE_TOKEN_URL, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code: params.code,
      client_id: config.clientId,
      client_secret: config.clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
      code_verifier: String(flow.verifier),
    }),
    signal: AbortSignal.timeout(10_000),
  })
  const body = (await response.json().catch(() => null)) as { id_token?: string } | null
  if (!response.ok || !body?.id_token) throw new GoogleSignInError("exchange_failed", "Google did not accept the sign-in. Try again.")

  let claims: Record<string, unknown>
  try {
    const verified = await jwtVerify(body.id_token, deps.keys ?? defaultKeys(), { issuer: GOOGLE_ISSUERS, audience: config.clientId, algorithms: ["RS256"] })
    claims = verified.payload as Record<string, unknown>
  } catch {
    throw new GoogleSignInError("invalid_token", "Google's answer could not be verified.")
  }
  if (claims.nonce !== flow.nonce) throw new GoogleSignInError("invalid_token", "Google's answer could not be verified.")
  if (typeof claims.email !== "string" || claims.email_verified !== true) throw new GoogleSignInError("email_unverified", "Your Google account's email address is not verified.")
  return {
    identity: { sub: String(claims.sub), email: claims.email.trim().toLowerCase(), name: typeof claims.name === "string" ? claims.name.slice(0, 120) : null },
    next: typeof flow.next === "string" ? flow.next : "/overview",
  }
}

/** Step 3: the user for a verified Google identity, created as a Viewer when allowed and new. */
export async function userForGoogleIdentity(db: Database, identity: GoogleIdentity, role = newGoogleUserRole()): Promise<{ id: string; roleId: string; created: boolean }> {
  const find = () =>
    db
      .select({ id: t.users.id, roleId: t.users.roleId, status: t.users.status })
      .from(t.users)
      .where(eq(sql`lower(${t.users.email})`, identity.email))
      .limit(1)
      .then((rows) => rows[0])
  const existing = await find()
  if (existing) {
    if (existing.status !== "active") throw new GoogleSignInError("disabled", "This account is disabled. Ask an administrator.")
    return { id: existing.id, roleId: existing.roleId, created: false }
  }
  if (!role) throw new GoogleSignInError("not_allowed", "There is no account for this Google address. Ask an administrator to add you.")
  const id = newId("usr")
  try {
    await db.insert(t.users).values({
      id,
      email: identity.email,
      name: identity.name ?? identity.email.split("@")[0],
      title: null,
      // Google accounts have no password: a random hash nobody knows keeps password sign-in closed.
      passwordHash: await bcrypt.hash(randomBytes(32).toString("hex"), 10),
      roleId: role,
      status: "active",
    })
  } catch (error) {
    // Two first sign-ins at once: the unique email index lets one insert win; use that account.
    const raced = await find()
    if (raced?.status === "active") return { id: raced.id, roleId: raced.roleId, created: false }
    throw error
  }
  await writeAudit(db, { actor: { id, role }, source: "ui", action: "user.created", status: "success", permissionDecision: "not_required", params: { method: "google", role }, newState: { role, status: "active" } })
  return { id, roleId: role, created: true }
}
