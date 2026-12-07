import type { Metadata } from "next"
import { redirect } from "next/navigation"

import { AuthShell } from "@/features/auth/auth-shell"
import { SignInForm } from "@/features/auth/sign-in-form"
import { safeNext } from "@/lib/auth/safe-next"
import { getActor } from "@/lib/auth/session"
import { googleConfig } from "@/lib/auth/google"
import { demoLoginEnabled } from "@/lib/auth/sign-in"

export const metadata: Metadata = { title: "Sign in" }

/** Messages for ?error=google_<code> from the Google callback. Unknown codes get the generic one. */
const GOOGLE_ERRORS: Record<string, string> = {
  google_cancelled: "Google sign-in was cancelled.",
  google_expired: "The Google sign-in took too long. Try again.",
  google_state_mismatch: "The Google sign-in could not be matched to this browser. Try again.",
  google_email_unverified: "Your Google account's email address is not verified.",
  google_not_allowed: "There is no account for this Google address. Ask an administrator to add you.",
  google_disabled: "This account is disabled. Ask an administrator.",
  google_rate_limited: "Too many attempts. Wait a few minutes and try again.",
  google_unavailable: "Google sign-in is not set up on this server.",
}

export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string | string[]; error?: string | string[] }> }) {
  const { next, error } = await searchParams
  const errorCode = typeof error === "string" && error.startsWith("google_") ? error : undefined
  const initialError = errorCode ? (GOOGLE_ERRORS[errorCode] ?? "Google sign-in did not work. Try again or use another way to sign in.") : undefined
  const target = typeof next === "string" ? next : undefined
  if (await getActor()) redirect(safeNext(target))
  const demoEnabled = demoLoginEnabled()
  return (
    <AuthShell note={demoEnabled ? "Demo accounts use synthetic data. Seeded accounts sign in with the password in .env.example (DEMO_USER_PASSWORD)." : undefined}>
      <SignInForm next={target} demoEnabled={demoEnabled} googleEnabled={googleConfig() !== null} initialError={initialError} />
    </AuthShell>
  )
}
