import type { Metadata } from "next"

import { LandingPage } from "@/features/landing/landing-page"

export const metadata: Metadata = {
  title: { absolute: "WebIntentOS: stop navigating, start accomplishing" },
  description: "An intelligent web operating layer that transforms natural language objectives into secure, executable application workflows.",
}

export default function Page() {
  return <LandingPage />
}
