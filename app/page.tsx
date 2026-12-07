import type { Metadata } from "next"

import { Landing3D } from "@/features/landing-3d/landing-3d"

export const metadata: Metadata = {
  title: { absolute: "WebIntentOS: stop navigating, start accomplishing" },
  description: "An intelligent web operating layer that transforms natural language objectives into secure, executable application workflows.",
}

export default function Page() {
  return <Landing3D />
}
