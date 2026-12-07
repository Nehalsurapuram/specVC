"use client"

import { ShieldCheckIcon } from "lucide-react"
import { parseAsStringLiteral, useQueryState } from "nuqs"

import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { PageHeader } from "@/kit/ui-patterns/page-header"
import { NavRemount } from "@/features/modules/list-parts"
import { ROLE_LABELS, useSession } from "@/features/session/session-context"

import { RolesMatrix } from "./roles-matrix"
import { UsersTable } from "./users-table"

const TABS = ["users", "roles"] as const

export function UsersPage({ lockedIds = [] }: { lockedIds?: string[] }) {
  const [tab, setTab] = useQueryState("tab", parseAsStringLiteral(TABS).withDefault("users"))
  const session = useSession()

  return (
    <>
      <PageHeader
        title="Users & Permissions"
        description="Who can sign in, what their role allows, and how roles map to permissions."
        meta={<span className="rounded-md bg-muted px-2 py-0.5 text-xs text-muted-foreground">You are {ROLE_LABELS[session.role] === "Admin" ? "an admin" : `a ${ROLE_LABELS[session.role].toLowerCase()}`}</span>}
      />
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <ShieldCheckIcon className="size-4 shrink-0 text-primary" aria-hidden />
        Permissions are enforced on the server for every action and every workflow step; hiding a button here is only a convenience.
      </p>
      <Tabs value={tab} onValueChange={(value) => void setTab(value === "users" ? null : (value as (typeof TABS)[number]))}>
        <TabsList variant="line" className="h-9 gap-4 p-0">
          <TabsTrigger value="users" className="flex-none px-0">
            Users
          </TabsTrigger>
          <TabsTrigger value="roles" className="flex-none px-0">
            Roles & permissions
          </TabsTrigger>
        </TabsList>
      </Tabs>
      <NavRemount>{tab === "roles" ? <RolesMatrix /> : <UsersTable lockedIds={lockedIds} />}</NavRemount>
    </>
  )
}
