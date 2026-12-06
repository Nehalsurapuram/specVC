"use client"

import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
  useSidebar,
} from "@/components/ui/sidebar"

import { useCustomizer } from "@/kit/customizer/customizer-provider"
import { Link, usePathname } from "@/kit/framework"
import { isActive } from "@/kit/shell/nav-active"
import { NavMain } from "@/kit/shell/nav-main"
import type { ShellConfig } from "@/kit/shell/types"

import { NavUser } from "./user-menu"

/** Fork of kit/shell/app-sidebar.tsx: a product header instead of the workspace switcher, and the real account menu. */

export function AppSidebar({ config, badges }: { config: ShellConfig; badges: Record<string, number> }) {
  const variant = useCustomizer((state) => state.sidebarVariant)
  const collapsible = useCustomizer((state) => state.sidebarCollapsible)
  const direction = useCustomizer((state) => state.direction)
  const pathname = usePathname()
  const { setOpenMobile } = useSidebar()
  const Brand = config.brand.logo

  return (
    <Sidebar variant={variant} collapsible={collapsible} side={direction === "rtl" ? "right" : "left"}>
      <SidebarHeader>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton size="lg" render={<Link href="/overview" onClick={() => setOpenMobile(false)} />}>
              <span className="flex aspect-square size-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
                <Brand className="size-4" />
              </span>
              <span className="grid flex-1 text-start text-sm leading-tight">
                <span className="truncate font-medium">{config.brand.name}</span>
                <span className="truncate text-xs text-muted-foreground">Intent operations</span>
              </span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarHeader>
      <SidebarContent>
        {/* A real box, not display: contents (some screen readers drop those): the nav is the links' landmark. */}
        <nav aria-label="Main" className="flex min-h-0 flex-1 flex-col">
          <NavMain groups={config.nav} badges={badges} />
          <SidebarGroup className="mt-auto">
            <SidebarGroupContent>
              <SidebarMenu className="gap-0.5">
                {config.secondary.map((link) => {
                  const Icon = link.icon
                  return (
                    <SidebarMenuItem key={link.href}>
                      <SidebarMenuButton size="sm" tooltip={link.title} isActive={isActive(pathname, link.href)} render={<Link href={link.href} onClick={() => setOpenMobile(false)} />}>
                        {Icon && <Icon />}
                        <span>{link.title}</span>
                      </SidebarMenuButton>
                    </SidebarMenuItem>
                  )
                })}
              </SidebarMenu>
            </SidebarGroupContent>
          </SidebarGroup>
        </nav>
      </SidebarContent>
      <SidebarFooter>
        <NavUser user={config.user} />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}
