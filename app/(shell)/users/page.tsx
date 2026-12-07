import type { Metadata } from "next"
import { Suspense } from "react"

import { UsersPage } from "@/features/users/users-page"
import { requirePage } from "@/lib/auth/guard"
import { DEMO_ACCOUNTS, demoLoginEnabled } from "@/lib/auth/sign-in"

export const metadata: Metadata = { title: "Users & Permissions" }

export default async function Page() {
  await requirePage("users:read")
  return (
    <Suspense>
      {/* The server refuses changes to these accounts too; this only explains it before anyone tries. */}
      <UsersPage lockedIds={demoLoginEnabled() ? Object.values(DEMO_ACCOUNTS) : []} />
    </Suspense>
  )
}
