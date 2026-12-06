"use client"

import { useQuery } from "@tanstack/react-query"
import { ArrowUpRightIcon, MailIcon } from "lucide-react"
import Link from "next/link"

import { Badge } from "@/components/ui/badge"
import { Button } from "@/components/ui/button"
import { formatDate, formatMoney, formatNumber, formatRelative } from "@/kit/data/format"
import { dataKeys, useAdapter } from "@/kit/data/hooks"
import { StatusPill } from "@/features/modules/list-parts"
import { DetailList, DetailSection, KpiTiles, RecordSheet, SheetError, SheetLoading } from "@/features/modules/record-sheet"
import type { Json } from "@/features/modules/types"
import { CUSTOMER_SEGMENT, CUSTOMER_STATUS, metaOf, ORDER_STATUS, TICKET_PRIORITY, TICKET_STATUS } from "@/features/modules/vocab"
import type { Resources } from "@/lib/data"
import type { CustomerDetail } from "@/lib/queries/customers"

type Detail = Json<CustomerDetail>

/** GET /api/data/customers/<id> returns the record with recent orders and tickets; shares the kit's record cache key. */
function useCustomer(id: string | null) {
  const adapter = useAdapter<Resources>()
  return useQuery({ queryKey: dataKeys.record("customers", id ?? ""), queryFn: async () => (await adapter.get("customers", id!)) as unknown as Detail, enabled: id !== null })
}

export function CustomerSheet({ id, onClose }: { id: string | null; onClose: () => void }) {
  const record = useCustomer(id)
  const customer = record.data

  return (
    <RecordSheet
      open={id !== null}
      onClose={onClose}
      title={customer ? customer.name : "Customer"}
      meta={customer && <StatusPill map={CUSTOMER_STATUS} value={customer.status} />}
      description={customer ? `${customer.company} · ${metaOf(CUSTOMER_SEGMENT, customer.segment).label}` : "Contact, orders and support history."}
      footer={
        customer && (
          <>
            <Button variant="outline" render={<Link href={`/orders?customer=${customer.id}`} />} nativeButton={false}>
              All orders
            </Button>
            <Button variant="outline" render={<Link href={`/transactions?customer=${customer.id}`} />} nativeButton={false}>
              Transactions
            </Button>
            <Button variant="outline" render={<Link href={`/tickets?customer=${customer.id}`} />} nativeButton={false}>
              Tickets
            </Button>
          </>
        )
      }
    >
      {record.isError ? (
        <SheetError error={record.error} onRetry={() => record.refetch()} />
      ) : !customer ? (
        <SheetLoading />
      ) : (
        <>
          <KpiTiles
            items={[
              { label: "Lifetime value", value: formatMoney(customer.lifetimeValueCents) },
              { label: "Orders", value: formatNumber(customer.orderCount) },
              { label: "Open tickets", value: formatNumber(customer.openTickets), tone: customer.openTickets > 0 ? "warning" : undefined },
              { label: "Failed payments", value: formatNumber(customer.failedPayments), tone: customer.failedPayments > 0 ? "danger" : undefined },
            ]}
          />

          <DetailSection title="Contact">
            <DetailList
              items={[
                {
                  label: "Email",
                  value: (
                    <a href={`mailto:${customer.email}`} className="inline-flex items-center gap-1.5 underline-offset-4 hover:underline">
                      <MailIcon className="size-3.5 text-muted-foreground" aria-hidden />
                      {customer.email}
                    </a>
                  ),
                },
                { label: "Company", value: customer.company },
                { label: "Segment", value: metaOf(CUSTOMER_SEGMENT, customer.segment).label },
                { label: "Location", value: `${customer.city}, ${customer.country}` },
                { label: "Customer since", value: formatDate(customer.createdAt) },
                { label: "Last order", value: customer.lastOrderAt ? formatRelative(customer.lastOrderAt) : "No orders yet" },
              ]}
            />
          </DetailSection>

          <DetailSection title="Recent orders" action={customer.orderCount > customer.recentOrders.length && <MoreLink href={`/orders?customer=${customer.id}`} label={`All ${formatNumber(customer.orderCount)}`} />}>
            {customer.recentOrders.length === 0 ? (
              <p className="text-sm text-muted-foreground">No orders yet.</p>
            ) : (
              <ul className="flex flex-col divide-y rounded-lg border">
                {customer.recentOrders.map((order) => (
                  <li key={order.id}>
                    <Link href={`/orders?open=${order.id}`} className="flex items-center gap-3 px-3 py-2 text-sm transition-colors hover:bg-muted/50">
                      <span className="font-mono text-xs">{order.number}</span>
                      <StatusPill map={ORDER_STATUS} value={order.status} />
                      <span className="ms-auto font-mono tabular-nums">{formatMoney(order.totalCents)}</span>
                      <span className="w-24 text-end text-xs text-muted-foreground">{formatDate(order.createdAt)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </DetailSection>

          <DetailSection title="Support tickets" action={customer.tickets.length > 0 && <MoreLink href={`/tickets?customer=${customer.id}`} label="View all" />}>
            {customer.tickets.length === 0 ? (
              <p className="text-sm text-muted-foreground">No support tickets.</p>
            ) : (
              <ul className="flex flex-col divide-y rounded-lg border">
                {customer.tickets.map((ticket) => (
                  <li key={ticket.id}>
                    <Link href={`/tickets?open=${ticket.id}`} className="flex flex-col gap-1.5 px-3 py-2 text-sm transition-colors hover:bg-muted/50">
                      <span className="flex items-center gap-2">
                        <span className="font-mono text-xs text-muted-foreground">{ticket.number}</span>
                        {/* Customer-supplied text: rendered as plain text only. */}
                        <span className="min-w-0 flex-1 truncate">{ticket.subject}</span>
                      </span>
                      <span className="flex flex-wrap items-center gap-2">
                        <StatusPill map={TICKET_STATUS} value={ticket.status} />
                        <Badge variant="outline" className="font-normal">
                          {metaOf(TICKET_PRIORITY, ticket.priority).label} priority
                        </Badge>
                        <span className="ms-auto text-xs text-muted-foreground">{formatRelative(ticket.createdAt)}</span>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </DetailSection>
        </>
      )}
    </RecordSheet>
  )
}

function MoreLink({ href, label }: { href: string; label: string }) {
  return (
    <Button variant="link" size="sm" className="h-auto px-0" render={<Link href={href} />} nativeButton={false}>
      {label}
      <ArrowUpRightIcon data-icon="inline-end" />
    </Button>
  )
}
