import type { Metadata } from "next"
import { redirect } from "next/navigation"

import { AuthShell } from "@/features/auth/auth-shell"
import { SignInForm } from "@/features/auth/sign-in-form"
import { getActor } from "@/lib/auth/session"
import { demoLoginEnabled } from "@/lib/auth/sign-in"

export const metadata: Metadata = { title: "Sign in" }

export default async function Page({ searchParams }: { searchParams: Promise<{ next?: string | string[] }> }) {
  const { next } = await searchParams
  const target = typeof next === "string" ? next : undefined
  if (await getActor()) redirect(target && target.startsWith("/") && !target.startsWith("//") ? target : "/overview")
  const demoEnabled = demoLoginEnabled()
  return (
    <AuthShell note={demoEnabled ? "Demo accounts use synthetic data. Seeded accounts sign in with the password in .env.example (DEMO_USER_PASSWORD)." : undefined}>
      <SignInForm next={target} demoEnabled={demoEnabled} />
    </AuthShell>
  )
}
