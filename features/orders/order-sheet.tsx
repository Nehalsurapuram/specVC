"use client"

import { useQuery } from "@tanstack/react-query"
import { AlertTriangleIcon, ArrowUpRightIcon } from "lucide-react"
import Link from "next/link"
import { useState } from "react"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field"
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/components/ui/table"
import { Textarea } from "@/components/ui/textarea"
import { formatMoney, formatNumber } from "@/kit/data/format"
import { dataKeys, useAdapter, useKitMutation } from "@/kit/data/hooks"
import { ConfirmDialog } from "@/features/modules/confirm-dialog"
import { dateTime } from "@/features/modules/format"
import { StatusPill } from "@/features/modules/list-parts"
import { DetailList, DetailSection, KpiTiles, RecordSheet, SheetError, SheetLoading } from "@/features/modules/record-sheet"
import { StatusChange } from "@/features/modules/status-change"
import { patchRecord, type Json } from "@/features/modules/types"
import { metaOf, ORDER_CHANNEL, ORDER_STATUS, TRANSACTION_STATUS } from "@/features/modules/vocab"
import { useCan } from "@/features/session/session-context"
import type { Resources } from "@/lib/data"
import type { OrderStatus } from "@/lib/db/schema"
import { ORDER_TRANSITIONS } from "@/lib/domain/vocab"
import type { OrderDetail } from "@/lib/queries/orders"

type Detail = Json<OrderDetail>

const DESTRUCTIVE = new Set(["cancelled", "failed"])

function useOrder(id: string | null) {
  const adapter = useAdapter<Resources>()
  return useQuery({ queryKey: dataKeys.record("orders", id ?? ""), queryFn: async () => (await adapter.get("orders", id!)) as unknown as Detail, enabled: id !== null })
}

export function OrderSheet({ id, onClose }: { id: string | null; onClose: () => void }) {
  const record = useOrder(id)
  const order = record.data
  const can = useCan()
  const [target, setTarget] = useState<string | null>(null)
  const [reason, setReason] = useState("")

  const update = useKitMutation(
    (input: { id: string; status: string; reason: string | null }) => patchRecord<Detail | null>("orders", input.id, { status: input.status, reason: input.reason, confirmed: true }),
    {
      success: (_, input) => ({ title: `Order ${order?.number ?? ""} is now ${metaOf(ORDER_STATUS, input.status).label.toLowerCase()}` }),
      invalidate: ["orders", "transactions", "customers", "inventory"],
    }
  )

  const next = order ? (ORDER_TRANSITIONS[order.status as OrderStatus] ?? []) : []
  const destructive = target !== null && DESTRUCTIVE.has(target)
  const subtotal = order?.items.reduce((sum, item) => sum + item.quantity * item.unitPriceCents, 0) ?? 0

  const ask = (status: string) => {
    update.reset()
    setReason("")
    setTarget(status)
  }
  const confirm = () => {
    if (!order || !target) return
    update.mutate({ id: order.id, status: target, reason: target === "failed" && reason.trim() ? reason.trim() : null }, { onSuccess: () => setTarget(null) })
  }

  return (
    <RecordSheet
      open={id !== null}
      onClose={onClose}
      title={order ? `Order ${order.number}` : "Order"}
      meta={order && <StatusPill map={ORDER_STATUS} value={order.status} />}
      description={order ? `${order.customerName} · ${order.customerCompany}` : "Items, payments and fulfilment status."}
      footer={
        order && (
          <>
            <Button variant="outline" render={<Link href={`/customers?open=${order.customerId}`} />} nativeButton={false}>
              Open customer
              <ArrowUpRightIcon data-icon="inline-end" />
            </Button>
            <Button variant="outline" render={<Link href={`/transactions?q=${encodeURIComponent(order.number)}`} />} nativeButton={false}>
              Payments
              <ArrowUpRightIcon data-icon="inline-end" />
            </Button>
          </>
        )
      }
    >
      {record.isError ? (
        <SheetError error={record.error} onRetry={() => record.refetch()} />
      ) : !order ? (
        <SheetLoading />
      ) : (
        <>
          <KpiTiles
            items={[
              { label: "Total", value: formatMoney(order.totalCents, { currency: order.currency }) },
              { label: "Items", value: formatNumber(order.itemCount) },
            ]}
          />

          {order.status === "failed" && (
            <Alert variant="destructive">
              <AlertTriangleIcon />
              <AlertTitle>Order failed</AlertTitle>
              <AlertDescription>{order.failureReason ?? "No reason was recorded."}</AlertDescription>
            </Alert>
          )}

          {can("orders:update") && (
            <DetailSection title="Change status">
              <StatusChange current={order.status} next={next} map={ORDER_STATUS} onApply={ask} disabled={update.isPending} label={`New status for order ${order.number}`} />
            </DetailSection>
          )}

          <DetailSection title="Order">
            <DetailList
              items={[
                { label: "Order number", value: order.number, mono: true },
                { label: "Placed", value: dateTime(order.createdAt) },
                { label: "Last updated", value: dateTime(order.updatedAt) },
                { label: "Channel", value: metaOf(ORDER_CHANNEL, order.channel).label },
                {
                  label: "Customer",
                  value: (
                    <Link href={`/customers?open=${order.customerId}`} className="underline-offset-4 hover:underline">
                      {order.customerName}
                    </Link>
                  ),
                },
                { label: "Ship to", value: order.shippingCountry },
                { label: "Failure reason", value: order.failureReason },
              ]}
            />
          </DetailSection>

          <DetailSection title={`Items (${order.items.length})`}>
            <div className="rounded-lg border">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Product</TableHead>
                    <TableHead className="text-end">Qty</TableHead>
                    <TableHead className="text-end">Unit</TableHead>
                    <TableHead className="text-end">Total</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {order.items.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell className="max-w-48">
                        <Link href={`/inventory?open=${item.productId}`} className="block truncate underline-offset-4 hover:underline">
                          {item.productName}
                        </Link>
                        <span className="font-mono text-xs text-muted-foreground">{item.sku}</span>
                      </TableCell>
                      <TableCell className="text-end font-mono tabular-nums">{formatNumber(item.quantity)}</TableCell>
                      <TableCell className="text-end font-mono tabular-nums">{formatMoney(item.unitPriceCents)}</TableCell>
                      <TableCell className="text-end font-mono tabular-nums">{formatMoney(item.quantity * item.unitPriceCents)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
                <TableFooter>
                  <TableRow>
                    <TableCell colSpan={3}>Items subtotal</TableCell>
                    <TableCell className="text-end font-mono tabular-nums">{formatMoney(subtotal)}</TableCell>
                  </TableRow>
                </TableFooter>
              </Table>
            </div>
          </DetailSection>

          <DetailSection title="Payments">
            {order.payments.length === 0 ? (
              <p className="text-sm text-muted-foreground">No payment attempts recorded for this order.</p>
            ) : (
              <ul className="flex flex-col divide-y rounded-lg border">
                {order.payments.map((payment) => (
                  <li key={payment.id}>
                    <Link href={`/transactions?open=${payment.id}`} className="flex flex-col gap-1 px-3 py-2 text-sm transition-colors hover:bg-muted/50">
                      <span className="flex items-center gap-2">
                        <span className="font-mono text-xs">{payment.reference}</span>
                        <StatusPill map={TRANSACTION_STATUS} value={payment.status} />
                        <span className="ms-auto font-mono tabular-nums">{formatMoney(payment.amountCents)}</span>
                      </span>
                      <span className="flex items-center gap-2 text-xs text-muted-foreground">
                        {dateTime(payment.createdAt)}
                        {payment.failureCode && <span className="font-mono text-destructive">{payment.failureCode}</span>}
                      </span>
                      {payment.failureReason && <span className="text-xs text-muted-foreground">{payment.failureReason}</span>}
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </DetailSection>
        </>
      )}

      <ConfirmDialog
        open={target !== null}
        onOpenChange={(value) => !value && setTarget(null)}
        title={target ? `Mark order ${order?.number ?? ""} as ${metaOf(ORDER_STATUS, target).label.toLowerCase()}?` : "Change status"}
        description={
          target === "cancelled"
            ? "Cancelling is final: the order cannot be reopened, and the customer will not receive it."
            : target === "failed"
              ? "The order is marked as failed and stops being fulfilled. It can be moved back to pending later."
              : `The order moves from ${metaOf(ORDER_STATUS, order?.status ?? "").label.toLowerCase()} to ${metaOf(ORDER_STATUS, target ?? "").label.toLowerCase()}. The change is recorded in the audit log.`
        }
        confirmLabel={target === "cancelled" ? "Cancel order" : target === "failed" ? "Mark as failed" : "Update status"}
        destructive={destructive}
        pending={update.isPending}
        error={update.error}
        onConfirm={confirm}
      >
        {target === "failed" && (
          <Field>
            <FieldLabel htmlFor="order-failure-reason">Reason (optional)</FieldLabel>
            <Textarea id="order-failure-reason" value={reason} maxLength={200} onChange={(event) => setReason(event.target.value)} placeholder="For example: payment declined by the card issuer" />
            <FieldDescription>Shown on the order and used when analysing failed orders.</FieldDescription>
          </Field>
        )}
      </ConfirmDialog>
    </RecordSheet>
  )
}
