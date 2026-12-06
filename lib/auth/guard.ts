import "server-only"

import { redirect } from "next/navigation"

import type { Actor } from "@/lib/tools/types"

import { can } from "./actor"
import type { Permission } from "./permissions"
import { getActor } from "./session"

/**
 * Server-side page guard. Hidden sidebar links are only a convenience; this is
 * the check: no session → sign-in, missing permission → /forbidden.
 */
export async function requirePage(permission: Permission | null): Promise<Actor> {
  const actor = await getActor()
  if (!actor) redirect("/sign-in")
  if (permission && !can(actor, permission)) redirect("/forbidden")
  return actor
}
