"use client"

import { AlertTriangleIcon, ArrowUpRightIcon } from "lucide-react"
import Link from "next/link"

import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { formatMoney } from "@/kit/data/format"
import { useRecord } from "@/kit/data/hooks"
import { dateTime } from "@/features/modules/format"
import { StatusPill } from "@/features/modules/list-parts"
import { DetailList, DetailSection, KpiTiles, RecordSheet, SheetError, SheetLoading } from "@/features/modules/record-sheet"
import { metaOf, PAYMENT_METHOD, TRANSACTION_STATUS, TRANSACTION_TYPE } from "@/features/modules/vocab"
import type { Resources } from "@/lib/data"

export function TransactionSheet({ id, onClose }: { id: string | null; onClose: () => void }) {
  const record = useRecord<Resources, "transactions">("transactions", id)
  const row = record.data

  return (
    <RecordSheet
      open={id !== null}
      onClose={onClose}
      title={row ? row.reference : "Transaction"}
      meta={row && <StatusPill map={TRANSACTION_STATUS} value={row.status} />}
      description={row ? `${metaOf(TRANSACTION_TYPE, row.type).label} by ${row.customerName}` : "Payment details and processor response."}
      footer={
        row && (
          <>
            <Button variant="outline" render={<Link href={`/customers?open=${row.customerId}`} />} nativeButton={false}>
              Open customer
              <ArrowUpRightIcon data-icon="inline-end" />
            </Button>
            {row.orderId && (
              <Button variant="outline" render={<Link href={`/orders?open=${row.orderId}`} />} nativeButton={false}>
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
      ) : !row ? (
        <SheetLoading />
      ) : (
        <>
          <KpiTiles
            items={[
              { label: row.type === "refund" ? "Refunded" : "Amount", value: formatMoney(row.amountCents, { currency: row.currency }) },
              { label: "Status", value: metaOf(TRANSACTION_STATUS, row.status).label, tone: row.status === "failed" ? "danger" : row.status === "pending" ? "warning" : undefined },
            ]}
          />
          {row.status === "failed" && (
            <Alert variant="destructive">
              <AlertTriangleIcon />
              <AlertTitle>{row.failureCode ? <span className="font-mono">{row.failureCode}</span> : "Payment failed"}</AlertTitle>
              <AlertDescription>{row.failureReason ?? "The processor did not give a reason."}</AlertDescription>
            </Alert>
          )}
          <DetailSection title="Payment">
            <DetailList
              items={[
                { label: "Reference", value: row.reference, mono: true },
                { label: "Date", value: dateTime(row.createdAt) },
                { label: "Type", value: metaOf(TRANSACTION_TYPE, row.type).label },
                { label: "Method", value: metaOf(PAYMENT_METHOD, row.method).label },
                { label: "Processor", value: row.processor },
                { label: "Currency", value: row.currency, mono: true },
                { label: "Amount", value: formatMoney(row.amountCents, { currency: row.currency }), mono: true },
                { label: "Failure code", value: row.failureCode, mono: true },
                { label: "Failure reason", value: row.failureReason },
              ]}
            />
          </DetailSection>
          <DetailSection title="Related records">
            <DetailList
              items={[
                {
                  label: "Customer",
                  value: (
                    <Link href={`/customers?open=${row.customerId}`} className="underline-offset-4 hover:underline">
                      {row.customerName}
                    </Link>
                  ),
                },
                {
                  label: "Order",
                  value: row.orderId ? (
                    <Link href={`/orders?open=${row.orderId}`} className="font-mono underline-offset-4 hover:underline">
                      {row.orderNumber ?? row.orderId}
                    </Link>
                  ) : null,
                },
                { label: "Record id", value: row.id, mono: true },
              ]}
            />
          </DetailSection>
        </>
      )}
    </RecordSheet>
  )
}
