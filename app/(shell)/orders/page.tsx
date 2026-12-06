import type { Metadata } from "next"
import { Suspense } from "react"

import { OrdersPage } from "@/features/orders/orders-page"
import { requirePage } from "@/lib/auth/guard"

export const metadata: Metadata = { title: "Orders" }

export default async function Page() {
  await requirePage("orders:read")
  return (
    <Suspense>
      <OrdersPage />
    </Suspense>
  )
}
