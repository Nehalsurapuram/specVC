import { redirect } from "next/navigation"

import { AppFrame } from "@/features/shell/app-frame"
import { getActor, toSessionView } from "@/lib/auth/session"

export default async function ShellLayout({ children }: { children: React.ReactNode }) {
  const actor = await getActor()
  if (!actor) redirect("/sign-in")
  return <AppFrame session={toSessionView(actor)}>{children}</AppFrame>
}
