import type { DateRange } from "./schema"

const DAY = 86_400_000

function startOfUtcDay(date: Date): Date {
  return new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()))
}

function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10)
}

export interface ResolvedRange {
  from: Date
  to: Date
  /** YYYY-MM-DD, inclusive: the values list pages read from ?from= and ?to=. */
  fromDay: string
  toDay: string
  label: string
}

const LABELS: Record<DateRange["preset"], string> = {
  today: "today",
  yesterday: "yesterday",
  last_7_days: "the last 7 days",
  last_30_days: "the last 30 days",
  last_90_days: "the last 90 days",
  this_month: "this month",
  last_month: "last month",
  custom: "the selected dates",
}

/** Turns a date preset into concrete UTC bounds. "Last 7 days" covers today and the six days before it. */
export function resolveDateRange(range: DateRange, now: Date): ResolvedRange {
  const today = startOfUtcDay(now)
  let from: Date
  let to: Date = new Date(today.getTime() + DAY - 1)
  switch (range.preset) {
    case "today":
      from = today
      break
    case "yesterday":
      from = new Date(today.getTime() - DAY)
      to = new Date(today.getTime() - 1)
      break
    case "last_7_days":
      from = new Date(today.getTime() - 6 * DAY)
      break
    case "last_30_days":
      from = new Date(today.getTime() - 29 * DAY)
      break
    case "last_90_days":
      from = new Date(today.getTime() - 89 * DAY)
      break
    case "this_month":
      from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1))
      break
    case "last_month":
      from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1))
      to = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1) - 1)
      break
    case "custom": {
      from = range.from ? new Date(`${range.from}T00:00:00.000Z`) : new Date(today.getTime() - 29 * DAY)
      to = range.to ? new Date(`${range.to}T23:59:59.999Z`) : to
      if (to < from) [from, to] = [new Date(to.getTime() - (to.getTime() % DAY)), new Date(from.getTime() + DAY - 1)]
      break
    }
  }
  const label = range.preset === "custom" ? `${isoDay(from)} to ${isoDay(to)}` : LABELS[range.preset]
  return { from, to, fromDay: isoDay(from), toDay: isoDay(to), label }
}
