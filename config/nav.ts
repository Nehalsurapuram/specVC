import {
  BarChart3Icon,
  BotIcon,
  BoxesIcon,
  CreditCardIcon,
  FileTextIcon,
  GaugeIcon,
  HistoryIcon,
  LayoutDashboardIcon,
  LifeBuoyIcon,
  ScrollTextIcon,
  SettingsIcon,
  ShieldCheckIcon,
  ShoppingCartIcon,
  UsersIcon,
  WorkflowIcon,
} from "lucide-react"

import type { Permission } from "@/lib/auth/permissions"
import type { NavGroup, NavLink } from "@/kit/shell/types"

/** A nav link with the permission needed to open it. Hidden links are refused by the server anyway. */
export type AppNavLink = NavLink & { permission?: Permission }
export type AppNavGroup = { label?: string; items: AppNavLink[] }

/**
 * One list drives the sidebar, the top nav, ⌘K and the G shortcuts
 * (G then the letter jumps to the page). The shell filters it by role.
 */
export const NAV: AppNavGroup[] = [
  {
    items: [
      { title: "Overview", href: "/overview", icon: LayoutDashboardIcon, shortcut: "o", permission: "dashboard:read" },
      { title: "Intent Studio", href: "/studio", icon: BotIcon, shortcut: "i", permission: "workflows:execute" },
      { title: "Workflows", href: "/workflows", icon: WorkflowIcon, shortcut: "w", permission: "workflows:execute" },
      { title: "Impact", href: "/impact", icon: GaugeIcon, shortcut: "m", permission: "dashboard:read" },
    ],
  },
  {
    label: "Operations",
    items: [
      { title: "Transactions", href: "/transactions", icon: CreditCardIcon, shortcut: "t", permission: "transactions:read" },
      { title: "Customers", href: "/customers", icon: UsersIcon, shortcut: "c", permission: "customers:read" },
      { title: "Orders", href: "/orders", icon: ShoppingCartIcon, shortcut: "r", permission: "orders:read", badge: "orders" },
      { title: "Inventory", href: "/inventory", icon: BoxesIcon, shortcut: "v", permission: "inventory:read", badge: "inventory" },
      { title: "Support Tickets", href: "/tickets", icon: LifeBuoyIcon, shortcut: "k", permission: "tickets:read", badge: "tickets" },
      { title: "Reports", href: "/reports", icon: BarChart3Icon, shortcut: "p", permission: "reports:read" },
    ],
  },
  {
    label: "Governance",
    items: [
      { title: "Execution History", href: "/history", icon: HistoryIcon, shortcut: "e", permission: "workflows:execute" },
      { title: "Audit Logs", href: "/audit", icon: ScrollTextIcon, shortcut: "a", permission: "audit:read" },
      { title: "Users & Permissions", href: "/users", icon: ShieldCheckIcon, shortcut: "u", permission: "users:read" },
    ],
  },
]

export const SECONDARY_NAV: AppNavLink[] = [
  { title: "Settings", href: "/settings", icon: SettingsIcon, shortcut: "s" },
  { title: "Documentation", href: "/workflows?tab=tools", icon: FileTextIcon, permission: "workflows:execute" },
]

/** The nav a user with these permissions may see. */
export function navFor(permissions: ReadonlySet<string>): { nav: NavGroup[]; secondary: NavLink[] } {
  const allowed = (link: AppNavLink) => !link.permission || permissions.has(link.permission)
  const strip = (link: AppNavLink): NavLink => {
    const copy: Partial<AppNavLink> = { ...link }
    delete copy.permission
    return copy as NavLink
  }
  return {
    nav: NAV.map((group) => ({ label: group.label, items: group.items.filter(allowed).map(strip) })).filter((group) => group.items.length > 0),
    secondary: SECONDARY_NAV.filter(allowed).map(strip),
  }
}
