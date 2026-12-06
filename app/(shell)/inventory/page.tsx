import type { Metadata } from "next"
import { Suspense } from "react"

import { InventoryPage } from "@/features/inventory/inventory-page"
import { requirePage } from "@/lib/auth/guard"

export const metadata: Metadata = { title: "Inventory" }

export default async function Page() {
  await requirePage("inventory:read")
  return (
    <Suspense>
      <InventoryPage />
    </Suspense>
  )
}
