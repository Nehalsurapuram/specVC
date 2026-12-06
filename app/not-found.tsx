import type { Metadata } from "next"

import { ErrorScreen } from "@/components/chronicle/error-screen"

export const metadata: Metadata = { title: "Page not found" }

export default function NotFound() {
  return (
    <ErrorScreen
      code="404"
      title="Page not found"
      description="We could not find that page. It may have moved, or the link may be mistyped."
      secondary={{ label: "Go to the home page", href: "/" }}
    />
  )
}
