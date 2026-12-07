"use client"

import { ChevronsUpDownIcon, LogOutIcon, PaletteIcon, ShieldCheckIcon } from "lucide-react"
import { useState } from "react"

import { Avatar, AvatarFallback } from "@/components/ui/avatar"
import { Badge } from "@/components/ui/badge"
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu"
import { SidebarMenu, SidebarMenuButton, SidebarMenuItem, useSidebar } from "@/components/ui/sidebar"
import { toast } from "@/components/ui/toast"
import { ROLE_LABELS, useSession } from "@/features/session/session-context"
import { Link } from "@/kit/framework"
import { initials } from "@/kit/shell/nav-user"
import type { ShellUser } from "@/kit/shell/types"
import { postJson } from "@/lib/client/fetch"

/** Signs out on the server (clears the HttpOnly cookie, writes the audit trail), then leaves the app. */
export function useSignOut() {
  const [pending, setPending] = useState(false)
  return {
    pending,
    signOut: async () => {
      setPending(true)
      try {
        await postJson("/api/auth/sign-out")
        // A full page load on purpose: it drops every cached query of the signed-out user.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.assign("/sign-in")
      } catch {
        setPending(false)
        toast.add({ type: "error", title: "Could not sign out", description: "Try again in a moment." })
      }
    },
  }
}

export function UserMenuContent({ user }: { user: ShellUser }) {
  const session = useSession()
  const { pending, signOut } = useSignOut()
  return (
    <>
      <DropdownMenuGroup>
        <DropdownMenuLabel className="p-0 font-normal">
          <div className="flex items-center gap-2 px-1 py-1.5 text-start text-sm">
            <Avatar className="size-8 rounded-lg">
              <AvatarFallback className="rounded-lg">{initials(user.name)}</AvatarFallback>
            </Avatar>
            <div className="grid flex-1 text-start text-sm leading-tight">
              <span className="truncate font-medium">{user.name}</span>
              <span className="truncate text-xs text-muted-foreground">{user.email}</span>
            </div>
            <Badge variant="secondary">{ROLE_LABELS[session.role]}</Badge>
          </div>
        </DropdownMenuLabel>
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      <DropdownMenuGroup>
        <DropdownMenuItem render={<Link href="/settings/account" />}>
          <ShieldCheckIcon />
          Account and security
        </DropdownMenuItem>
        <DropdownMenuItem render={<Link href="/settings/appearance" />}>
          <PaletteIcon />
          Appearance
        </DropdownMenuItem>
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      <DropdownMenuGroup>
        <DropdownMenuItem disabled={pending} onClick={signOut}>
          <LogOutIcon />
          {pending ? "Signing out…" : "Sign out"}
        </DropdownMenuItem>
      </DropdownMenuGroup>
    </>
  )
}

export function NavUser({ user }: { user: ShellUser }) {
  const { isMobile } = useSidebar()
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger render={<SidebarMenuButton size="lg" className="data-popup-open:bg-sidebar-accent data-popup-open:text-sidebar-accent-foreground" />}>
            <Avatar className="size-8 rounded-lg">
              <AvatarFallback className="rounded-lg">{initials(user.name)}</AvatarFallback>
            </Avatar>
            <div className="grid flex-1 text-start text-sm leading-tight">
              <span className="truncate font-medium">{user.name}</span>
              <span className="truncate text-xs text-muted-foreground">{user.email}</span>
            </div>
            <ChevronsUpDownIcon className="ms-auto" />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="min-w-60" side={isMobile ? "bottom" : "right"} align="end" sideOffset={4}>
            <UserMenuContent user={user} />
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}
