import type { Metadata } from "next"

import { ImpactPage } from "@/features/impact/impact-page"
import { requirePage } from "@/lib/auth/guard"

import results from "@/docs/benchmarks/results.json"

export const metadata: Metadata = { title: "Impact" }

export default async function Page() {
  await requirePage("dashboard:read")
  return <ImpactPage results={results} />
}
