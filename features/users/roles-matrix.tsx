"use client"

import { useQuery } from "@tanstack/react-query"
import { CheckIcon, MinusIcon, ShieldCheckIcon } from "lucide-react"
import { Fragment } from "react"

import { Skeleton } from "@/components/ui/skeleton"
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { formatNumber } from "@/kit/data/format"
import { IconTile } from "@/kit/ui-patterns/icon-tile"
import { ErrorState } from "@/kit/ui-patterns/query-state"
import { Widget } from "@/kit/widgets/widget"
import { plural } from "@/features/modules/format"
import type { Json } from "@/features/modules/types"
import { humanize } from "@/features/modules/vocab"
import { useSession } from "@/features/session/session-context"
import { getJson } from "@/lib/client/fetch"
import type { roleMatrix } from "@/lib/queries/users"

type Matrix = Json<Awaited<ReturnType<typeof roleMatrix>>>

export function RolesMatrix() {
  const session = useSession()
  const matrix = useQuery({ queryKey: ["roles", "matrix"], queryFn: () => getJson<Matrix>("/api/roles") })

  if (matrix.isError) return <ErrorState error={matrix.error} onRetry={() => matrix.refetch()} />
  if (!matrix.data) {
    return (
      <div className="flex flex-col gap-4">
        <div className="grid gap-3 md:grid-cols-3">
          {Array.from({ length: 3 }, (_, index) => (
            <Skeleton key={index} className="h-32 rounded-2xl" />
          ))}
        </div>
        <Skeleton className="h-96 rounded-2xl" />
      </div>
    )
  }

  const { roles, permissions, grants } = matrix.data
  const granted = new Set(grants)
  const groups = Object.entries(
    permissions.reduce<Record<string, typeof permissions>>((all, permission) => {
      ;(all[permission.resource] ??= []).push(permission)
      return all
    }, {})
  )

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 md:grid-cols-3">
        {roles.map((role) => {
          const count = permissions.filter((permission) => granted.has(`${role.id}|${permission.id}`)).length
          return (
            <Widget key={role.id} className="gap-3">
              <div className="flex items-start gap-3 px-(--card-spacing)">
                <IconTile icon={ShieldCheckIcon} tone={role.id === "admin" ? "lead" : role.id === "manager" ? "info" : "muted"} size="sm" />
                <div className="flex min-w-0 flex-col gap-1">
                  <span className="flex items-center gap-2 font-medium">
                    {role.name}
                    {role.id === session.role && <span className="text-xs font-normal text-muted-foreground">(your role)</span>}
                  </span>
                  <span className="text-sm text-muted-foreground">{role.description}</span>
                </div>
              </div>
              <div className="flex gap-4 px-(--card-spacing) text-xs text-muted-foreground">
                <span>
                  <span className="font-mono text-foreground tabular-nums">{formatNumber(count)}</span> of {formatNumber(permissions.length)} permissions
                </span>
                <span>{plural(role.members, "active member")}</span>
              </div>
            </Widget>
          )
        })}
      </div>

      <div className="overflow-hidden rounded-2xl bg-card shadow-(--surface-shadow)">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="ps-4">Permission</TableHead>
              {roles.map((role) => (
                <TableHead key={role.id} className="w-28 text-center">
                  {role.name}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {groups.map(([resource, items]) => (
              <Fragment key={resource}>
                <TableRow className="bg-muted/40 hover:bg-muted/40">
                  <TableCell colSpan={roles.length + 1} className="ps-4 text-xs font-medium tracking-wide text-muted-foreground uppercase">
                    {humanize(resource)}
                  </TableCell>
                </TableRow>
                {items.map((permission) => (
                  <TableRow key={permission.id}>
                    <TableCell className="ps-4">
                      <span className="flex flex-col">
                        <span className="text-sm">{permission.description}</span>
                        <span className="font-mono text-xs text-muted-foreground">{permission.id}</span>
                      </span>
                    </TableCell>
                    {roles.map((role) => {
                      const has = granted.has(`${role.id}|${permission.id}`)
                      return (
                        <TableCell key={role.id} className="text-center">
                          {has ? <CheckIcon className="mx-auto size-4 text-success" aria-label={`${role.name} has ${permission.id}`} /> : <MinusIcon className="mx-auto size-4 text-muted-foreground/40" aria-label={`${role.name} does not have ${permission.id}`} />}
                        </TableCell>
                      )
                    })}
                  </TableRow>
                ))}
              </Fragment>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  )
}
