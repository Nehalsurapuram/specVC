"use client"

import { createContext, useContext, useMemo } from "react"

import type { SessionView } from "@/lib/auth/session-view"

const SessionContext = createContext<SessionView | null>(null)

/**
 * The signed-in user for client components. Permissions here only decide what
 * to show; every action is checked again on the server.
 */
export function SessionProvider({ session, children }: { session: SessionView; children: React.ReactNode }) {
  return <SessionContext.Provider value={session}>{children}</SessionContext.Provider>
}

export function useSession(): SessionView {
  const session = useContext(SessionContext)
  if (!session) throw new Error("useSession must be used inside the app shell.")
  return session
}

export function useCan(): (permission: string) => boolean {
  const session = useSession()
  const set = useMemo(() => new Set(session.permissions), [session.permissions])
  return (permission) => set.has(permission)
}

export const ROLE_LABELS: Record<SessionView["role"], string> = { admin: "Admin", manager: "Manager", viewer: "Viewer" }
