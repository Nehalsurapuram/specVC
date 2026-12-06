import type { RoleId } from "@/lib/db/schema"

/** A serialisable view of the signed-in user for client components. Permissions are display hints only. */
export interface SessionView {
  id: string
  name: string
  email: string
  role: RoleId
  permissions: string[]
}
