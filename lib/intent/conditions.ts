import { CUSTOMER_SEGMENTS, ORDER_CHANNELS, PAYMENT_METHODS, PRODUCT_CATEGORIES } from "@/lib/db/schema"

import type { Intent } from "./schema"

/**
 * Conditions a user can state in an objective, and whether the plan for an
 * intent applies them. Pure: no I/O, no clock.
 *
 * The rule interpreter uses the extractors to keep a condition in the intent.
 * The resolver uses `unappliedConditions` for every interpreter (rules or a
 * model): a condition that no registered tool can apply is asked about before
 * anything runs. It is never dropped, because that would run a broader query
 * than the one requested and report it as done.
 */

const anyOf = (text: string, pairs: [RegExp, string][]) => [...new Set(pairs.filter(([pattern]) => pattern.test(text)).map(([, value]) => value))]

const METHOD_WORDS: [RegExp, (typeof PAYMENT_METHODS)[number]][] = [
  [/\b(credit|debit)?\s*cards?\b/, "card"],
  [/\bbank[-\s]transfers?\b|\bwire\s+transfers?\b|\bach\b/, "bank_transfer"],
  [/\b(digital\s+)?wallets?\b|\bapple\s+pay\b|\bgoogle\s+pay\b/, "wallet"],
]
const CHANNEL_WORDS: [RegExp, (typeof ORDER_CHANNELS)[number]][] = [
  [/\b(web|website|web\s*shop|online\s+store)\b/, "web"],
  [/\bmobile(\s+app)?\b/, "mobile"],
  [/\bpartners?\b/, "partner"],
  [/\bsales[-\s](team|reps?|channel)\b|\bdirect\s+sales\b/, "sales"],
]
const SEGMENT_WORDS: [RegExp, (typeof CUSTOMER_SEGMENTS)[number]][] = [
  [/\benterprise\b/, "enterprise"],
  [/\bmid[-\s]?market\b/, "mid_market"],
  [/\bsmbs?\b|\bsmall\s+(and\s+medium\s+)?business(es)?\b/, "smb"],
]

export const paymentMethodsIn = (text: string): string[] => anyOf(text.toLowerCase(), METHOD_WORDS)
export const channelsIn = (text: string): string[] => anyOf(text.toLowerCase(), CHANNEL_WORDS)
export const segmentsIn = (text: string): string[] => anyOf(text.toLowerCase(), SEGMENT_WORDS)

/** A product category named in the text: one of the catalog's (`known`), or a name the catalog does not have (`unknown`). */
export function categoryIn(text: string): { known: string | null; unknown: string | null } {
  const lower = text.toLowerCase()
  const known = PRODUCT_CATEGORIES.find((category) => new RegExp(`\\b${category.toLowerCase()}\\b`).test(lower)) ?? null
  if (known) return { known, unknown: null }
  const named = text.match(/\b(?:in|from|of)\s+(?:the\s+)?["“]?([A-Za-z][\w&-]*(?:\s+[A-Za-z][\w&-]*)?)["”]?\s+(?:product\s+)?category\b/i) ?? text.match(/\bcategory\s+(?:of\s+)?["“]?([A-Za-z][\w&-]*(?:\s+[A-Z][\w&-]*)?)/i)
  return { known: null, unknown: named?.[1] ?? null }
}

const AMOUNT = /(?:(over|above|more\s+than|greater\s+than|at\s+least|exceeding|bigger\s+than|larger\s+than|>=?|under|below|less\s+than|at\s+most|smaller\s+than|cheaper\s+than|<=?)\s*)?(?:\$\s?(\d[\d,]*(?:\.\d+)?)\s*(k)?\b|\b(\d[\d,]*(?:\.\d+)?)\s*(k)?\s*(?:dollars|usd|bucks)\b)/i

/** A money amount condition ("over $500", "under 1,000 dollars"). */
export function amountIn(text: string): { minAmountCents: number | null; maxAmountCents: number | null; phrase: string } | null {
  const match = text.match(AMOUNT)
  if (!match) return null
  const value = Number((match[2] ?? match[4]).replaceAll(",", "")) * (match[3] || match[5] ? 1000 : 1)
  if (!Number.isFinite(value)) return null
  const cents = Math.round(value * 100)
  const below = /^(under|below|less|at\s+most|smaller|cheaper|<)/i.test(match[1] ?? "")
  return { minAmountCents: below ? null : cents, maxAmountCents: below ? cents : null, phrase: match[0].trim() }
}

const COUNTRIES = [
  "United States", "United Kingdom", "Germany", "France", "Netherlands", "Canada", "Australia", "India", "Singapore", "Japan",
  "China", "Brazil", "Spain", "Italy", "Mexico", "Ireland", "Sweden", "Norway", "Denmark", "Switzerland", "Poland", "Austria", "Belgium",
  "Europe", "Asia", "Africa", "North America", "South America", "America", "Britain", "England",
]

/** A country or region named as a condition ("in Germany", "from the UK"). */
export function countryIn(text: string): string | null {
  const named = COUNTRIES.find((country) => new RegExp(`\\b${country}\\b`, "i").test(text))
  if (named) return named
  return text.match(/\b(USA|US|UK|EU|EMEA|APAC|LATAM)\b/)?.[1] ?? null
}

/** "customers who have not ordered in 90 days", "no orders since March". */
export function inactivityIn(text: string): string | null {
  return text.match(/\b(?:have\s+not|haven['’]t|has\s+not|hasn['’]t|did\s+not|didn['’]t|never|not)\s+(?:placed\s+(?:an?\s+|any\s+)?|made\s+(?:an?\s+|any\s+)?)?(?:ordered|orders?|bought|purchased|paid|logged\s+in)\b[^.?!]*/i)?.[0] ?? text.match(/\bno\s+(?:orders?|purchases?|activity)\s+(?:in|for|since)\b[^.?!]*/i)?.[0] ?? null
}

const MONTHS = ["january", "february", "march", "april", "may", "june", "july", "august", "september", "october", "november", "december"]

/**
 * The period a report request names. Reports cover one calendar month: this
 * month or the previous one. A named month maps to one of those when it is
 * one of them; any other period (another month, a quarter, a year, a week)
 * is returned as `other` so the server can ask instead of picking a month.
 */
export function reportPeriodIn(text: string, now: Date): { preset: "this_month" | "last_month" | null; other: string | null } {
  const lower = text.toLowerCase()
  if (/\b(this|current)\s+month\b|\bmonth[-\s]to[-\s]date\b/.test(lower)) return { preset: "this_month", other: null }
  if (/\b(last|previous|past)\s+month['’]?s?\b/.test(lower)) return { preset: "last_month", other: null }
  const year = lower.match(/\b(20\d{2})\b/)?.[1]
  const monthIndex = MONTHS.findIndex((month) => new RegExp(`\\b${month}\\b`).test(lower) && !(month === "may" && /\bmay\s+(i|you|we|be)\b/.test(lower)))
  if (monthIndex >= 0) {
    const current = now.getUTCMonth()
    const previous = (current + 11) % 12
    const previousYear = current === 0 ? now.getUTCFullYear() - 1 : now.getUTCFullYear()
    if (monthIndex === current && (!year || Number(year) === now.getUTCFullYear())) return { preset: "this_month", other: null }
    if (monthIndex === previous && (!year || Number(year) === previousYear)) return { preset: "last_month", other: null }
    return { preset: null, other: `${MONTHS[monthIndex][0].toUpperCase()}${MONTHS[monthIndex].slice(1)}${year ? ` ${year}` : ""}` }
  }
  const other = lower.match(/\b(?:(?:this|last|previous|past|next)\s+(?:quarter|year|week|fortnight)|q[1-4](?:\s+20\d{2})?|year[-\s]to[-\s]date|ytd|20\d{2}|yesterday|today|(?:last|past)\s+\w+\s+(?:days|weeks|months))\b/)?.[0]
  return { preset: null, other: other ?? null }
}

export interface UnappliedCondition {
  kind: "amount" | "country" | "inactivity" | "segment" | "method" | "channel" | "category" | "priority" | "period" | "customer"
  phrase: string
}

const PERIOD_MODULES = new Set<Intent["module"]>(["transactions", "orders", "products", "reports", "dashboard"])

/**
 * The conditions in `command` or `intent` that the plan for `intent` would not
 * apply, because no registered tool (or no step of the template) filters on
 * them. Mirrors the planner's templates (lib/planner/index.ts).
 */
export function unappliedConditions(command: string, intent: Intent): UnappliedCondition[] {
  const f = intent.filters
  const found: UnappliedCondition[] = []
  const search = intent.operation === "search" || intent.operation === "export"
  const unresolvedCustomers = intent.module === "customers" && (f.status ?? []).includes("unresolved")

  const amount = amountIn(command)
  if (amount || f.minAmountCents !== null || f.maxAmountCents !== null) {
    found.push({ kind: "amount", phrase: amount?.phrase ?? [f.minAmountCents !== null ? `at least $${f.minAmountCents / 100}` : "", f.maxAmountCents !== null ? `at most $${f.maxAmountCents / 100}` : ""].filter(Boolean).join(" and ") })
  }
  const country = countryIn(command)
  if (country) found.push({ kind: "country", phrase: `in ${country}` })
  const inactive = inactivityIn(command)
  if (inactive) found.push({ kind: "inactivity", phrase: inactive.trim() })

  const segments = [...new Set([...(f.segment ?? []), ...segmentsIn(command)])]
  if (segments.length && !(intent.module === "customers" && !unresolvedCustomers)) found.push({ kind: "segment", phrase: `${segments.join(" or ").replace("_", "-")} customers` })
  if ((f.method ?? []).length && !(intent.module === "transactions" && search)) found.push({ kind: "method", phrase: `paid by ${(f.method ?? []).join(" or ").replace("_", " ")}` })
  if ((f.channel ?? []).length && !(intent.module === "orders" && search)) found.push({ kind: "channel", phrase: `${(f.channel ?? []).join(" or ")} channel` })

  const category = categoryIn(command)
  if (category.unknown) found.push({ kind: "category", phrase: `the "${category.unknown}" category, which is not in the catalog` })
  else if (f.category && !["inventory", "products", "tasks"].includes(intent.module)) found.push({ kind: "category", phrase: `the ${f.category} category` })

  if ((f.priority ?? []).length && intent.module !== "tickets") found.push({ kind: "priority", phrase: `${(f.priority ?? []).join(" or ")} priority` })
  if (f.dateRange && !PERIOD_MODULES.has(intent.module) && intent.operation !== "update") found.push({ kind: "period", phrase: `the period (${f.dateRange.preset === "custom" ? `${f.dateRange.from} to ${f.dateRange.to}` : f.dateRange.preset.replaceAll("_", " ")})` })

  const customer = intent.entities.find((entity) => entity.type === "customer")
  const customerModules = intent.module === "orders" || intent.module === "transactions" || intent.module === "tickets"
  if (customer && !(customerModules && (search || intent.operation === "update"))) found.push({ kind: "customer", phrase: `customer ${customer.reference}` })
  return found
}
