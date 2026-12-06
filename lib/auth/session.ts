import "server-only"

import { cookies } from "next/headers"
import { cache } from "react"

import { getDb } from "@/lib/db"
import type { Actor } from "@/lib/tools/types"

import { loadActor } from "./actor"
import { SESSION_COOKIE, verifySession } from "./token"

/** The signed-in user for this request, with permissions from the database, or null. Cached per request. */
export const getActor = cache(async (): Promise<Actor | null> => {
  const store = await cookies()
  const userId = await verifySession(store.get(SESSION_COOKIE)?.value)
  if (!userId) return null
  return loadActor(await getDb(), userId)
})

/** A serialisable view of the actor for client components. Permissions are display hints only. */
export interface SessionView {
  id: string
  name: string
  email: string
  role: Actor["role"]
  permissions: string[]
}

export function toSessionView(actor: Actor): SessionView {
  return { id: actor.id, name: actor.name, email: actor.email, role: actor.role, permissions: [...actor.permissions].sort() }
}
