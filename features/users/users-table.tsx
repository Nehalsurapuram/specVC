"use client"

import { BanIcon, CheckCircle2Icon, UsersIcon } from "lucide-react"
import { useMemo, useState } from "react"

import { PersonAvatar } from "@/components/chronicle/person-avatar"
import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { toast } from "@/components/ui/toast"
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select"
import { DataTable, type DataColumn } from "@/kit/data-table/data-table"
import { FacetedFilter } from "@/kit/data-table/faceted-filter"
import { DataTablePagination } from "@/kit/data-table/pagination"
import { formatNumber, formatRelative } from "@/kit/data/format"
import { useKitMutation, useList } from "@/kit/data/hooks"
import { useListState } from "@/kit/data/url-state"
import { EmptyState, ErrorState } from "@/kit/ui-patterns/query-state"
import { ConfirmDialog } from "@/features/modules/confirm-dialog"
import { CountStrip, ResetButton, SearchBox, StatusPill } from "@/features/modules/list-parts"
import { patchRecord } from "@/features/modules/types"
import { useFacetCounts } from "@/features/modules/use-facet-counts"
import { optionsOf, ROLE_IDS, USER_STATUS, USER_STATUSES } from "@/features/modules/vocab"
import { ROLE_LABELS, useCan, useSession } from "@/features/session/session-context"
import type { Resources } from "@/lib/data"

const FILTERS = ["role", "status"] as const

type User = Resources["users"]
type Role = keyof typeof ROLE_LABELS

const ROLE_ITEMS: Record<string, string> = ROLE_LABELS
/** Role changes and enabling report a refusal (self-change, last admin) as a toast; disabling shows it in its dialog. */
function toastError(error: Error) {
  toast.add({ type: "error", title: "Could not change the user", description: error.message })
}

const ROLE_OPTIONS = ROLE_IDS.map((role) => ({ value: role, label: ROLE_LABELS[role] }))

/** `lockedIds`: the one-click demo accounts, which stay as seeded while demo sign-in is on. */
export function UsersTable({ lockedIds = [] }: { lockedIds?: string[] }) {
  // An empty default sort lets the server order by role (admins first), then name.
  const list = useListState({ filters: FILTERS, defaultSort: "" })
  const session = useSession()
  const can = useCan()
  const manage = can("users:manage")
  const [disabling, setDisabling] = useState<User | null>(null)

  const rows = useList<Resources, "users">("users", list.query)
  const counts = useFacetCounts("users", list.query, "role", ROLE_IDS)

  const change = useKitMutation((input: { user: User; role?: Role; status?: string }) => patchRecord<User | null>("users", input.user.id, { ...(input.role ? { role: input.role } : {}), ...(input.status ? { status: input.status } : {}) }), {
    success: (_, input) => ({
      title: input.role ? `${input.user.name} is now ${ROLE_LABELS[input.role].toLowerCase() === "admin" ? "an admin" : `a ${ROLE_LABELS[input.role].toLowerCase()}`}` : input.status === "disabled" ? `${input.user.name} is disabled` : `${input.user.name} is enabled`,
      description: input.status === "disabled" ? "They can no longer sign in or run workflows." : undefined,
    }),
    invalidate: ["users"],
  })

  const columns = useMemo<DataColumn<User>[]>(
    () => [
      {
        id: "name",
        header: "Name",
        sortId: "name",
        hideable: false,
        cell: (row) => (
          <div className="flex min-w-0 items-center gap-3">
            <PersonAvatar name={row.name} />
            <div className="flex min-w-0 flex-col">
              <span className="flex items-center gap-2 truncate font-medium">
                {row.name}
                {row.id === session.id && (
                  <Badge variant="secondary" className="font-normal">
                    You
                  </Badge>
                )}
              </span>
              <span className="truncate text-xs text-muted-foreground">{row.title ? `${row.title} · ${row.email}` : row.email}</span>
            </div>
          </div>
        ),
      },
      {
        id: "role",
        header: "Role",
        sortId: "role",
        className: "w-40",
        cell: (row) =>
          manage && row.id !== session.id && !lockedIds.includes(row.id) ? (
            <Select items={ROLE_ITEMS} value={row.role} disabled={change.isPending} onValueChange={(value) => value && value !== row.role && change.mutate({ user: row, role: value as Role }, { onError: (error) => toastError(error) })}>
              <SelectTrigger size="sm" aria-label={`Role of ${row.name}`} className="h-7 w-28 border-transparent bg-transparent shadow-none hover:border-input">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {ROLE_IDS.map((role) => (
                    <SelectItem key={role} value={role}>
                      {ROLE_LABELS[role]}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          ) : (
            <span className="px-2 text-sm">{ROLE_LABELS[row.role as Role] ?? row.role}</span>
          ),
      },
      { id: "status", header: "Status", className: "w-28", cell: (row) => <StatusPill map={USER_STATUS} value={row.status} /> },
      { id: "lastLoginAt", header: "Last sign-in", sortId: "lastLoginAt", sortDescFirst: true, className: "w-36", cell: (row) => <span className="text-muted-foreground">{row.lastLoginAt ? formatRelative(row.lastLoginAt) : "Never"}</span> },
      { id: "workflows", header: "Workflows run", className: "w-32 text-end", cell: (row) => <span className="font-mono tabular-nums">{formatNumber(row.workflows)}</span> },
      ...(manage
        ? [
            {
              id: "actions",
              header: "Access",
              hideable: false,
              className: "w-32 text-end",
              cell: (row: User) =>
                row.id === session.id ? (
                  <span className="text-xs text-muted-foreground">Your account</span>
                ) : lockedIds.includes(row.id) ? (
                  <span className="text-xs text-muted-foreground" title="Kept as seeded so the one-click demo sign-in works for everyone.">
                    Demo account
                  </span>
                ) : row.status === "active" ? (
                  <Button variant="ghost" size="sm" className="text-destructive" disabled={change.isPending} onClick={() => setDisabling(row)}>
                    <BanIcon data-icon="inline-start" />
                    Disable
                  </Button>
                ) : (
                  <Button variant="ghost" size="sm" disabled={change.isPending} onClick={() => change.mutate({ user: row, status: "active" }, { onError: (error) => toastError(error) })}>
                    <CheckCircle2Icon data-icon="inline-start" />
                    Enable
                  </Button>
                ),
            } satisfies DataColumn<User>,
          ]
        : []),
    ],
    // The mutation object is stable; pending state and permissions decide the controls.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [manage, session.id, change.isPending, lockedIds]
  )

  const filtered = list.activeFilterCount > 0

  return (
    <>
      <CountStrip
        total={rows.data?.total}
        noun={filtered ? "matching users" : "users"}
        loading={rows.isFetching}
        segments={ROLE_IDS.map((role) => ({ value: role, label: ROLE_LABELS[role], count: counts[role], active: list.filters.role.includes(role) }))}
        onSegment={(role) => list.setFilter("role", list.filters.role.length === 1 && list.filters.role[0] === role ? [] : [role])}
      />

      <div className="flex flex-wrap items-center gap-2">
        <SearchBox label="Search users" placeholder="Name or email" value={list.searchInput} onChange={list.setSearch} />
        <FacetedFilter title="Role" value={list.filters.role} onChange={(value) => list.setFilter("role", value)} options={ROLE_OPTIONS} />
        <FacetedFilter title="Status" value={list.filters.status} onChange={(value) => list.setFilter("status", value)} options={optionsOf(USER_STATUSES, USER_STATUS)} />
        {filtered && <ResetButton onClick={list.clearFilters} />}
      </div>

      {rows.isError ? (
        <ErrorState error={rows.error} onRetry={() => rows.refetch()} />
      ) : (
        <div className="flex flex-col gap-3">
          <DataTable
            label="Users"
            columns={columns}
            rows={rows.data?.rows}
            getRowId={(row) => row.id}
            loading={rows.isPending}
            sort={list.sort}
            onSortChange={list.setSort}
            empty={<EmptyState icon={UsersIcon} className="border bg-card" title={filtered ? "No users match" : "No users"} description={filtered ? "Clear the search and filters to see everyone." : "Users are created by an administrator."} />}
          />
          {rows.data && rows.data.total > 0 && (
            <DataTablePagination page={rows.data.page} pageSize={rows.data.pageSize} total={rows.data.total} pageCount={rows.data.pageCount} onPageChange={list.setPage} onPageSizeChange={list.setPageSize} />
          )}
        </div>
      )}

      <ConfirmDialog
        open={disabling !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDisabling(null)
            change.reset()
          }
        }}
        title={`Disable ${disabling?.name ?? "this user"}?`}
        description="They are signed out of new requests, cannot sign in, and cannot run workflows. Their history and audit records are kept. You can enable them again at any time."
        confirmLabel="Disable user"
        destructive
        pending={change.isPending}
        error={change.error}
        onConfirm={() => disabling && change.mutate({ user: disabling, status: "disabled" }, { onSuccess: () => setDisabling(null) })}
      />
    </>
  )
}
