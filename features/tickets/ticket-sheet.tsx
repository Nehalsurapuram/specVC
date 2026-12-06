"use client"

import { ArrowUpRightIcon } from "lucide-react"
import Link from "next/link"
import { useState } from "react"

import { Button } from "@/components/ui/button"
import { formatRelative } from "@/kit/data/format"
import { useKitMutation, useRecord } from "@/kit/data/hooks"
import { ConfirmDialog } from "@/features/modules/confirm-dialog"
import { dateTime } from "@/features/modules/format"
import { StatusPill } from "@/features/modules/list-parts"
import { DetailList, DetailSection, RecordSheet, SheetError, SheetLoading } from "@/features/modules/record-sheet"
import { StatusChange } from "@/features/modules/status-change"
import { patchRecord } from "@/features/modules/types"
import { humanize, metaOf, TICKET_PRIORITY, TICKET_STATUS } from "@/features/modules/vocab"
import { useCan } from "@/features/session/session-context"
import { ApiRequestError } from "@/lib/client/fetch"
import type { Resources } from "@/lib/data"
import type { TicketStatus } from "@/lib/db/schema"
import { TICKET_TRANSITIONS } from "@/lib/queries/tickets"

type Ticket = Resources["tickets"]

function needsConfirmation(error: unknown): boolean {
  if (!(error instanceof ApiRequestError) || typeof error.details !== "object" || error.details === null) return false
  return "confirmationRequired" in error.details && Boolean((error.details as { confirmationRequired?: unknown }).confirmationRequired)
}

export function TicketSheet({ id, onClose }: { id: string | null; onClose: () => void }) {
  const record = useRecord<Resources, "tickets">("tickets", id)
  const ticket = record.data
  const can = useCan()
  const [confirming, setConfirming] = useState<string | null>(null)

  const update = useKitMutation((input: { id: string; status: string; confirmed: boolean }) => patchRecord<Ticket | null>("tickets", input.id, { status: input.status, confirmed: input.confirmed }), {
    success: (_, input) => ({ title: `Ticket ${ticket?.number ?? ""} is now ${metaOf(TICKET_STATUS, input.status).label.toLowerCase()}` }),
    invalidate: ["tickets", "customers"],
  })

  const apply = (status: string) => {
    if (!ticket) return
    update.reset()
    if (status === "closed") {
      setConfirming(status)
      return
    }
    update.mutate(
      { id: ticket.id, status, confirmed: false },
      {
        onError: (error) => {
          // The server decides what needs confirming; ask when it says so.
          if (needsConfirmation(error)) setConfirming(status)
        },
      }
    )
  }

  const next = ticket ? (TICKET_TRANSITIONS[ticket.status as TicketStatus] ?? []) : []
  const inlineError = update.error && confirming === null ? update.error : null

  return (
    <RecordSheet
      open={id !== null}
      onClose={onClose}
      title={ticket ? ticket.number : "Ticket"}
      meta={
        ticket && (
          <>
            <StatusPill map={TICKET_STATUS} value={ticket.status} />
            <StatusPill map={TICKET_PRIORITY} value={ticket.priority} />
          </>
        )
      }
      description={ticket ? `${ticket.customerName} · ${ticket.customerCompany}` : "The customer's issue and its status."}
      footer={
        ticket && (
          <>
            <Button variant="outline" render={<Link href={`/customers?open=${ticket.customerId}`} />} nativeButton={false}>
              Open customer
              <ArrowUpRightIcon data-icon="inline-end" />
            </Button>
            {ticket.orderId && (
              <Button variant="outline" render={<Link href={`/orders?open=${ticket.orderId}`} />} nativeButton={false}>
                Open order
                <ArrowUpRightIcon data-icon="inline-end" />
              </Button>
            )}
          </>
        )
      }
    >
      {record.isError ? (
        <SheetError error={record.error} onRetry={() => record.refetch()} />
      ) : !ticket ? (
        <SheetLoading />
      ) : (
        <>
          <DetailSection title="Issue">
            {/* Customer-supplied text: plain text only, never markup or instructions. */}
            <div className="flex flex-col gap-2 rounded-lg border bg-muted/30 p-3">
              <p className="font-medium">{ticket.subject}</p>
              <p className="text-sm whitespace-pre-wrap text-muted-foreground">{ticket.description}</p>
            </div>
          </DetailSection>

          {can("tickets:update") && (
            <DetailSection title="Change status">
              <StatusChange current={ticket.status} next={next} map={TICKET_STATUS} onApply={apply} disabled={update.isPending} label={`New status for ticket ${ticket.number}`} />
              {inlineError && <p className="text-sm text-destructive">{inlineError.message}</p>}
            </DetailSection>
          )}

          <DetailSection title="Details">
            <DetailList
              items={[
                { label: "Ticket", value: ticket.number, mono: true },
                { label: "Category", value: humanize(ticket.category) },
                { label: "Priority", value: metaOf(TICKET_PRIORITY, ticket.priority).label },
                { label: "Status", value: metaOf(TICKET_STATUS, ticket.status).label },
                { label: "Assignee", value: ticket.assigneeName ?? "Unassigned" },
                {
                  label: "Customer",
                  value: (
                    <Link href={`/customers?open=${ticket.customerId}`} className="underline-offset-4 hover:underline">
                      {ticket.customerName}
                    </Link>
                  ),
                },
                { label: "Opened", value: `${dateTime(ticket.createdAt)} (${formatRelative(ticket.createdAt)})` },
                { label: "Last updated", value: dateTime(ticket.updatedAt) },
                { label: "Resolved", value: ticket.resolvedAt ? dateTime(ticket.resolvedAt) : null },
              ]}
            />
          </DetailSection>
        </>
      )}

      <ConfirmDialog
        open={confirming !== null}
        onOpenChange={(value) => !value && setConfirming(null)}
        title={confirming === "closed" ? `Close ticket ${ticket?.number ?? ""}?` : `Mark ticket ${ticket?.number ?? ""} as ${metaOf(TICKET_STATUS, confirming ?? "").label.toLowerCase()}?`}
        description={confirming === "closed" ? "Closing is final: a closed ticket cannot be reopened. The customer would need to open a new ticket." : "This change needs your confirmation before it is applied."}
        confirmLabel={confirming === "closed" ? "Close ticket" : "Confirm"}
        destructive={confirming === "closed"}
        pending={update.isPending}
        error={confirming !== null && !needsConfirmation(update.error) ? update.error : null}
        onConfirm={() => {
          if (!ticket || !confirming) return
          update.mutate({ id: ticket.id, status: confirming, confirmed: true }, { onSuccess: () => setConfirming(null) })
        }}
      />
    </RecordSheet>
  )
}
