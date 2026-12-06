import { eq } from "drizzle-orm"
import type { Metadata } from "next"
import { redirect } from "next/navigation"

import { AccountSettingsPage } from "@/features/settings/account-page"
import { getActor } from "@/lib/auth/session"
import { getDb } from "@/lib/db"
import * as t from "@/lib/db/schema"

export const metadata: Metadata = { title: "Account and security" }

export default async function Page() {
  const actor = await getActor()
  if (!actor) redirect("/sign-in")
  const [user] = await (await getDb()).select({ title: t.users.title, lastLoginAt: t.users.lastLoginAt, createdAt: t.users.createdAt }).from(t.users).where(eq(t.users.id, actor.id))
  return <AccountSettingsPage title={user?.title ?? null} lastLoginAt={user?.lastLoginAt?.toISOString() ?? null} memberSince={user?.createdAt.toISOString() ?? null} />
}
