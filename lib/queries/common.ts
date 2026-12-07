import { asc, desc, sql, type SQL } from "drizzle-orm"
import type { AnyPgColumn } from "drizzle-orm/pg-core"
import { z } from "zod"

/**
 * The list contract every module shares with the kit's tables
 * (kit/data/list.ts): page, pageSize, search, sort and filters in; rows,
 * total, page, pageSize and pageCount out. Parsed with Zod, because it comes
 * from the address bar or from a model.
 */
// Up to 200 values: tools pass id lists of that size (selected rows, customer ids from a ticket search).
const FilterValue = z.union([z.string().max(120), z.array(z.string().max(120)).max(200)])

export const ListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(500).default(20),
  search: z.string().max(120).optional(),
  sort: z
    .array(z.object({ id: z.string().regex(/^[a-zA-Z]{1,40}$/), desc: z.boolean() }))
    .max(3)
    .optional(),
  filters: z.record(z.string().regex(/^[a-zA-Z]{1,40}$/), FilterValue.optional()).optional(),
})
export type ListQueryInput = z.input<typeof ListQuerySchema>
export type ParsedListQuery = z.output<typeof ListQuerySchema>

export interface ListResult<T> {
  rows: T[]
  total: number
  page: number
  pageSize: number
  pageCount: number
}

/** A record as JSON sends it: dates become ISO strings. */
export type Serialized<T> = { [K in keyof T]: T[K] extends Date ? string : T[K] extends Date | null ? string | null : T[K] }

export function filterValues(query: ParsedListQuery, key: string): string[] {
  const value = query.filters?.[key]
  if (value === undefined || value === "") return []
  return (Array.isArray(value) ? value : value.split(",")).map((item) => item.trim()).filter(Boolean)
}

/** Keeps only values from an allow-list, so a filter can never smuggle text into a query. */
export function allowed<T extends string>(values: string[], vocabulary: readonly T[]): T[] {
  return values.filter((value): value is T => (vocabulary as readonly string[]).includes(value))
}

/** A `from` or `to` filter (YYYY-MM-DD or ISO). `to` covers the whole day. */
export function dateBound(query: ParsedListQuery, key: "from" | "to"): Date | undefined {
  const raw = filterValues(query, key)[0]
  if (!raw) return undefined
  const date = new Date(/^\d{4}-\d{2}-\d{2}$/.test(raw) ? `${raw}T00:00:00.000Z` : raw)
  if (Number.isNaN(date.getTime())) return undefined
  if (key === "to" && /^\d{4}-\d{2}-\d{2}$/.test(raw)) date.setUTCHours(23, 59, 59, 999)
  return date
}

/** `%term%` with LIKE wildcards escaped. */
export function likeTerm(search: string): string {
  return `%${search.trim().replace(/[\\%_]/g, (match) => `\\${match}`)}%`
}

export function orderBy(query: ParsedListQuery, columns: Record<string, AnyPgColumn | SQL>, fallback: (SQL | AnyPgColumn)[]): (SQL | AnyPgColumn)[] {
  const rules = (query.sort ?? []).filter((rule) => rule.id in columns)
  if (rules.length === 0) return fallback
  return rules.map((rule) => (rule.desc ? desc(columns[rule.id]!) : asc(columns[rule.id]!)))
}

export function pageOf<T>(rows: T[], total: number, query: ParsedListQuery): ListResult<T> {
  return { rows, total, page: query.page, pageSize: query.pageSize, pageCount: Math.max(1, Math.ceil(total / query.pageSize)) }
}

export function offset(query: ParsedListQuery): number {
  return (query.page - 1) * query.pageSize
}

/** Prefixed random id, e.g. tsk_k2x9q4m1z8ab. */
export function newId(prefix: string): string {
  const bytes = crypto.getRandomValues(new Uint8Array(12))
  return `${prefix}_${Array.from(bytes, (byte) => "abcdefghijklmnopqrstuvwxyz0123456789"[byte % 36]).join("")}`
}

export const countAll = sql<number>`count(*)::int`

/** Builds a list query from page URL parameters (?q=&status=a,b&sort=-createdAt&from=&to=). */
export function listQueryFromParams(params: Record<string, string | undefined>, pageSize: number): ParsedListQuery {
  const filters: Record<string, string[]> = {}
  for (const [key, value] of Object.entries(params)) {
    if (!value || ["q", "sort", "page", "size", "open", "selected", "tab"].includes(key)) continue
    if (/^[a-zA-Z]{1,40}$/.test(key)) filters[key] = value.split(",").slice(0, 50)
  }
  if (params.selected) filters.ids = params.selected.split(",").slice(0, 200)
  const sort = (params.sort ?? "")
    .split(",")
    .filter((part) => /^-?[a-zA-Z]{1,40}$/.test(part))
    .slice(0, 3)
    .map((part) => (part.startsWith("-") ? { id: part.slice(1), desc: true } : { id: part, desc: false }))
  // pageSize comes from server code (exports read up to EXPORT_LIMIT rows), not from the request;
  // the schema's 500-row cap is for client list requests.
  const parsed = ListQuerySchema.parse({ pageSize: Math.min(pageSize, 500), search: params.q || undefined, sort: sort.length ? sort : undefined, filters })
  return { ...parsed, pageSize: Math.max(1, Math.floor(pageSize)) }
}
