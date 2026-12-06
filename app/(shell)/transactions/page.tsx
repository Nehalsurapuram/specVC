import type { Metadata } from "next"
import { Suspense } from "react"

import { TransactionsPage } from "@/features/transactions/transactions-page"
import { requirePage } from "@/lib/auth/guard"

export const metadata: Metadata = { title: "Transactions" }

export default async function Page() {
  await requirePage("transactions:read")
  return (
    <Suspense>
      <TransactionsPage />
    </Suspense>
  )
}
