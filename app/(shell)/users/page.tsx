import type { Metadata } from "next"
import { Suspense } from "react"

import { UsersPage } from "@/features/users/users-page"
import { requirePage } from "@/lib/auth/guard"

export const metadata: Metadata = { title: "Users & Permissions" }

export default async function Page() {
  await requirePage("users:read")
  return (
    <Suspense>
      <UsersPage />
    </Suspense>
  )
}
