import { z } from "zod"

import { DateRangeSchema } from "@/lib/intent/schema"

/** Record ids as stored ("ord_00042", "tsk_k2x9q4m1z8ab"). */
export const RecordId = z.string().regex(/^[a-z]{2,5}_[a-z0-9]{3,32}$/, "Not a record id")
/** An id or a business number (SO-10042, TCK-1042, WIO-PER-001). */
export const RecordRef = z.string().regex(/^([a-z]{2,5}_[a-z0-9]{3,32}|[A-Z]{2,4}-[A-Z0-9-]{2,16})$/, "Not a record id or number")
export const OptionalDateRange = DateRangeSchema.nullable().default(null)
export const Limit = (fallback: number, max = 500) => z.number().int().min(1).max(max).default(fallback)

/** Keeps tool outputs small: the first rows for display, every id for later steps. */
export const PREVIEW_ROWS = 25

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count.toLocaleString("en-US")} ${count === 1 ? one : many}`
}

export function money(cents: number): string {
  return (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: cents % 100 === 0 ? 0 : 2 })
}
