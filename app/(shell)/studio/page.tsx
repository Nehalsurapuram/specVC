import type { Metadata } from "next"
import { Suspense } from "react"

import { IntentStudio } from "@/features/intent/intent-studio"
import { requirePage } from "@/lib/auth/guard"

export const metadata: Metadata = { title: "Intent Studio" }

export default async function Page() {
  await requirePage("workflows:execute")
  return (
    <Suspense>
      <IntentStudio />
    </Suspense>
  )
}
