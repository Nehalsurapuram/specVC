"use client"

import { KeyRoundIcon, LogOutIcon, ShieldCheckIcon, UserIcon } from "lucide-react"
import Link from "next/link"

import { Button } from "@/components/ui/button"
import { ROLE_LABELS, useSession } from "@/features/session/session-context"
import { useSignOut } from "@/features/shell/user-menu"
import { formatDate } from "@/kit/data/format"
import { SettingsCard } from "@/kit/settings/section"
import { StatusBadge } from "@/kit/ui-patterns/status-badge"
import { PERMISSIONS, ROLES, type Permission } from "@/lib/auth/permissions"

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between">
      <dt className="text-sm text-muted-foreground">{label}</dt>
      <dd className="text-sm font-medium">{children}</dd>
    </div>
  )
}

/** The signed-in account: who you are, what your role allows (as the server enforces it) and signing out. */
export function AccountSettingsPage({ title, lastLoginAt, memberSince }: { title: string | null; lastLoginAt: string | null; memberSince: string | null }) {
  const session = useSession()
  const { signOut, pending } = useSignOut()
  const granted = new Set(session.permissions)
  const role = ROLES.find((entry) => entry.id === session.role)
  const all = Object.entries(PERMISSIONS) as [Permission, string][]

  return (
    <div className="flex flex-col gap-6">
      <SettingsCard title="Profile" description="Accounts are managed by an administrator in Users & Permissions." icon={UserIcon}>
        <dl className="flex flex-col gap-3">
          <Row label="Name">{session.name}</Row>
          <Row label="Email">{session.email}</Row>
          {title && <Row label="Title">{title}</Row>}
          <Row label="Role">
            <StatusBadge tone="info">{ROLE_LABELS[session.role as keyof typeof ROLE_LABELS] ?? session.role}</StatusBadge>
          </Row>
          {memberSince && <Row label="Member since">{formatDate(memberSince)}</Row>}
          {lastLoginAt && <Row label="Last sign-in">{formatDate(lastLoginAt, "datetime")}</Row>}
        </dl>
      </SettingsCard>

      <SettingsCard
        title="What your role allows"
        description={`${role?.description ?? ""} Permissions are loaded from the database on every request and checked on the server before each action.`}
        icon={ShieldCheckIcon}
        tone="success"
      >
        <ul className="grid gap-2 sm:grid-cols-2">
          {all.map(([permission, label]) => (
            <li key={permission} className="flex items-start gap-2 text-sm">
              <StatusBadge tone={granted.has(permission) ? "success" : "muted"} className="shrink-0">
                {granted.has(permission) ? "Allowed" : "No"}
              </StatusBadge>
              <span>
                {label} <code className="text-xs text-muted-foreground">{permission}</code>
              </span>
            </li>
          ))}
        </ul>
      </SettingsCard>

      <SettingsCard
        title="Session"
        description="Your session is a signed, HttpOnly cookie that expires after 12 hours. Signing out clears it and is recorded in the audit trail."
        icon={KeyRoundIcon}
        action={
          <Button variant="outline" onClick={() => void signOut()} disabled={pending}>
            <LogOutIcon data-icon="inline-start" />
            Sign out
          </Button>
        }
      >
        {granted.has("audit:read") ? (
          <Button variant="link" className="px-0" render={<Link href={`/audit?user=${session.id}`} />} nativeButton={false}>
            View your activity in the audit trail
          </Button>
        ) : (
          <p className="text-sm text-muted-foreground">Your workflow runs are listed in Execution History.</p>
        )}
      </SettingsCard>
    </div>
  )
}
