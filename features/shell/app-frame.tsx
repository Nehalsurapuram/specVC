"use client"

import { useQuery } from "@tanstack/react-query"
import { BotIcon, BoxesIcon, CreditCardIcon, KeyboardIcon, LifeBuoyIcon, MoonIcon, ShoppingCartIcon, SparklesIcon, UsersIcon, type LucideIcon } from "lucide-react"
import { useTheme } from "next-themes"
import { useRouter } from "next/navigation"
import { useCallback, useMemo } from "react"

import { BRAND } from "@/config/brand"
import { navFor } from "@/config/nav"
import { SessionProvider } from "@/features/session/session-context"
import { CommandMenuProvider, type CommandAction, type CommandSearchResult } from "@/kit/command/command-menu"
import type { ShellConfig } from "@/kit/shell/types"
import { ShortcutsProvider, useShortcutsHelp } from "@/kit/shortcuts/shortcuts"
import type { SessionView } from "@/lib/auth/session-view"
import { getJson } from "@/lib/client/fetch"
import type { SearchHit } from "@/lib/queries/search"

import { AppShell } from "./app-shell"
import { RunDock } from "./run-dock"

const SEARCH_ICONS: Record<SearchHit["kind"], LucideIcon> = {
  customer: UsersIcon,
  order: ShoppingCartIcon,
  transaction: CreditCardIcon,
  ticket: LifeBuoyIcon,
  product: BoxesIcon,
}

const QUICK_INTENTS = [
  "Find all failed transactions from the last seven days",
  "Identify products with low inventory and create restocking tasks",
  "Find customers with unresolved support tickets",
  "Generate a monthly sales report",
]

function useBadges() {
  return useQuery({
    queryKey: ["kit", "badges"],
    queryFn: () => getJson<Record<string, number>>("/api/badges"),
    staleTime: 30_000,
  }).data
}

function Frame({ config, children }: { config: ShellConfig; children: React.ReactNode }) {
  const badges = useBadges() ?? {}
  return (
    <AppShell config={config} badges={badges} aside={<RunDock />}>
      {children}
    </AppShell>
  )
}

function Commands({ links, children }: { links: ShellConfig["nav"][number]["items"]; children: React.ReactNode }) {
  const { resolvedTheme, setTheme } = useTheme()
  const help = useShortcutsHelp()
  const router = useRouter()

  const actions = useMemo<CommandAction[]>(
    () => [
      ...QUICK_INTENTS.map((intent, index) => ({
        id: `intent-${index}`,
        title: intent,
        icon: SparklesIcon,
        group: "Run an intent",
        run: () => router.push(`/studio?prompt=${encodeURIComponent(intent)}`),
      })),
      { id: "studio", title: "Open Intent Studio", icon: BotIcon, group: "Actions", run: () => router.push("/studio") },
      {
        id: "theme",
        title: resolvedTheme === "dark" ? "Switch to light mode" : "Switch to dark mode",
        icon: MoonIcon,
        shortcut: "D",
        group: "Preferences",
        run: () => setTheme(resolvedTheme === "dark" ? "light" : "dark"),
      },
      { id: "shortcuts", title: "Keyboard shortcuts", icon: KeyboardIcon, shortcut: "?", group: "Preferences", run: () => help?.openHelp() },
    ],
    [help, resolvedTheme, router, setTheme]
  )

  const search = useCallback(async (text: string): Promise<CommandSearchResult[]> => {
    const hits = await getJson<SearchHit[]>(`/api/search?q=${encodeURIComponent(text)}`)
    return hits.map((hit) => ({ id: `${hit.kind}-${hit.id}`, title: hit.title, subtitle: hit.subtitle, href: hit.href, group: hit.group, icon: SEARCH_ICONS[hit.kind] }))
  }, [])

  return (
    <CommandMenuProvider links={links} actions={actions} search={search} description="Search customers, orders, transactions and tickets, jump to a page, or start an intent.">
      {children}
    </CommandMenuProvider>
  )
}

/** The signed-in frame: kit shell with a role-filtered nav, ⌘K, G shortcuts and the workflow run dock. */
export function AppFrame({ session, children }: { session: SessionView; children: React.ReactNode }) {
  const { nav, secondary } = useMemo(() => navFor(new Set(session.permissions)), [session.permissions])
  const config = useMemo<ShellConfig>(
    () => ({
      brand: { name: BRAND.name, logo: BRAND.mark },
      nav,
      secondary,
      workspaces: [],
      user: { name: session.name, email: session.email },
    }),
    [nav, secondary, session.email, session.name]
  )
  const links = useMemo(() => [...nav.flatMap((group) => group.items), ...secondary], [nav, secondary])

  return (
    <SessionProvider session={session}>
      <ShortcutsProvider
        links={links}
        extra={[
          { keys: ["⌘", "K"], label: "Search and actions" },
          { keys: ["⌘", "B"], label: "Collapse or expand the sidebar" },
          { keys: ["D"], label: "Toggle dark mode" },
          { keys: ["?"], label: "Show these shortcuts" },
        ]}
      >
        <Commands links={links}>
          <Frame config={config}>{children}</Frame>
        </Commands>
      </ShortcutsProvider>
    </SessionProvider>
  )
}
