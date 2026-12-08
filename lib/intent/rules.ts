import { ORDER_STATUSES, TICKET_PRIORITIES, TICKET_STATUSES, type RiskLevel } from "@/lib/db/schema"

import { amountIn, categoryIn, channelsIn, countryIn, paymentMethodsIn, segmentsIn } from "./conditions"
import { EMPTY_FILTERS, type DateRange, type Intent, type IntentFilters, type IntentModule, type IntentOperation } from "./schema"

/**
 * Deterministic interpreter. It runs when no model is configured, when the
 * model fails or times out, and in tests. It understands the documented
 * example objectives and their common variations; anything it cannot map
 * with confidence becomes a clarification question, never a guess.
 */

const NUMBER_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  fourteen: 14, fifteen: 15, twenty: 20, thirty: 30, sixty: 60, ninety: 90,
}

function toNumber(word: string): number | null {
  if (/^\d+$/.test(word)) return Number(word)
  return NUMBER_WORDS[word] ?? null
}

export function parseDateRange(text: string): DateRange | null {
  const t = text.toLowerCase()
  const iso = [...t.matchAll(/\b(\d{4}-\d{2}-\d{2})\b/g)].map((match) => match[1])
  if (iso.length >= 2) return { preset: "custom", from: iso[0], to: iso[1] }
  if (/\btoday\b/.test(t)) return { preset: "today", from: null, to: null }
  if (/\byesterday\b/.test(t)) return { preset: "yesterday", from: null, to: null }
  if (/\b(this|current)\s+month\b|\bmonth[-\s]to[-\s]date\b/.test(t)) return { preset: "this_month", from: null, to: null }
  if (/\b(last|previous|past)\s+month\b/.test(t)) return { preset: "last_month", from: null, to: null }
  if (/\b(this|last|past|previous)\s+week\b/.test(t)) return { preset: "last_7_days", from: null, to: null }
  if (/\b(this|last|past|previous)\s+quarter\b/.test(t)) return { preset: "last_90_days", from: null, to: null }
  const days = t.match(/\b(?:last|past|previous|recent)\s+(\w+)\s+days?\b/) ?? t.match(/\b(\w+)\s+days?\b/)
  if (days) {
    const n = toNumber(days[1])
    if (n !== null) {
      if (n <= 1) return { preset: "today", from: null, to: null }
      if (n <= 7) return { preset: "last_7_days", from: null, to: null }
      if (n <= 30) return { preset: "last_30_days", from: null, to: null }
      return { preset: "last_90_days", from: null, to: null }
    }
  }
  return null
}

function parseCount(text: string): number | null {
  const match = text.toLowerCase().match(/\b(?:top|the|first|best|highest[-\s]selling)\s+(\d{1,2}|one|two|three|four|five|six|seven|eight|nine|ten)\b/)
  if (!match) return null
  const n = toNumber(match[1])
  return n !== null && n >= 1 && n <= 100 ? n : null
}

const ORDER_REF = /\b(SO-\d{3,8})\b/i

const NAME = "([A-Z][\\p{Ll}'-]+(?:\\s+[A-Z][\\p{Ll}'-]+)?)"
const NOT_NAMES = new Set(["Cancel", "Mark", "Set", "Change", "Update", "Move", "The", "This", "That", "Order", "Orders", "Please", "Ship", "Fail", "Show", "Find", "List", "Get", "Give", "Display", "Which", "What", "All", "Export", "Me"])

/**
 * A capitalized customer name in "Ravi's order", "the order for Ravi Patel" or
 * "transactions for Harbor Logistics". Matched literally; resolved to one
 * customer by the lookup tool later, never guessed. Countries are not names.
 */
export function customerNameIn(command: string, nouns = "orders?"): string | null {
  const possessive = command.match(new RegExp(`${NAME}['’]s\\s+(?:\\w+\\s+){0,2}(?:${nouns})\\b`, "u"))
  const prepositional = command.match(new RegExp(`\\b(?:${nouns})\\s+(?:\\w+\\s+){0,2}?(?:for|of|from|placed\\s+by|by)\\s+${NAME}`, "u"))
  // A sentence-initial verb is capitalized too ("Cancel Ravi's order"): drop leading command words.
  const words = (possessive?.[1] ?? prepositional?.[1] ?? "").trim().split(/\s+/).filter(Boolean)
  while (words.length && NOT_NAMES.has(words[0])) words.shift()
  const name = words.join(" ").slice(0, 60)
  return name && !countryIn(name) && !categoryIn(name).known ? name : null
}
const TICKET_REF = /\b(TCK-\d{3,8})\b/i

interface Draft {
  objective: string
  module: IntentModule
  operation: IntentOperation
  additionalOperations?: IntentOperation[]
  entities?: Intent["entities"]
  filters?: Partial<IntentFilters>
  limit?: number | null
  targetStatus?: string | null
  constraints?: string[]
  expectedOutput: Intent["expectedOutput"]
  missingInformation?: string[]
  requiredPermissions: string[]
  riskLevel: RiskLevel
  confidence: number
  clarificationQuestion?: string | null
}

function build(draft: Draft): Intent {
  const missing = draft.missingInformation ?? []
  return {
    objective: draft.objective.slice(0, 300),
    module: draft.module,
    operation: draft.operation,
    additionalOperations: draft.additionalOperations ?? [],
    entities: draft.entities ?? [],
    filters: { ...EMPTY_FILTERS, ...draft.filters },
    limit: draft.limit ?? null,
    targetStatus: draft.targetStatus ?? null,
    constraints: draft.constraints ?? [],
    expectedOutput: draft.expectedOutput,
    missingInformation: missing,
    requiredPermissions: draft.requiredPermissions,
    riskLevel: draft.riskLevel,
    needsClarification: missing.length > 0,
    clarificationQuestion: missing.length > 0 ? (draft.clarificationQuestion ?? missing[0]) : null,
    confidence: draft.confidence,
  }
}

const UNSUPPORTED = "I could not map this to a supported operation."
const SUGGESTIONS =
  'Try an objective such as "Find all failed transactions from the last seven days", "Identify products with low inventory and create restocking tasks" or "Show pending orders and export them as CSV".'

export function clarification(command: string, question: string, module: IntentModule = "dashboard"): Intent {
  return build({
    objective: command || "Unclear objective",
    module,
    operation: "navigate",
    expectedOutput: "navigation",
    missingInformation: [question],
    clarificationQuestion: question,
    requiredPermissions: [],
    riskLevel: "low",
    confidence: 0.2,
  })
}

const PAGE_WORDS: [RegExp, string][] = [
  [/\baudit\b/, "audit"],
  [/\b(execution\s+)?history\b|\bpast\s+runs?\b/, "history"],
  [/\busers?\b|\bpermissions?\b|\broles?\b/, "users"],
  [/\bsettings?\b|\bpreferences?\b/, "settings"],
  [/\bworkflows?\b|\btools?\s+catalog\b/, "workflows"],
  [/\breports?\b/, "reports"],
  [/\btickets?\b|\bsupport\b/, "tickets"],
  [/\binventory\b|\bstock\b|\bproducts?\b/, "inventory"],
  [/\borders?\b/, "orders"],
  [/\bcustomers?\b|\bclients?\b/, "customers"],
  [/\btransactions?\b|\bpayments?\b/, "transactions"],
  [/\b(overview|dashboard|home)\b/, "overview"],
]

/** Interprets a normalized command. Pure: no I/O, no clock. */
export function interpretWithRules(command: string): Intent {
  const text = command.toLowerCase()
  const dateRange = parseDateRange(text)
  const wantsExport = /\b(export|download|csv|spreadsheet)\b/.test(text)
  const count = parseCount(text)

  // --- Updates to specific records (write operations) ----------------------
  const orderRef = command.match(ORDER_REF)?.[1]?.toUpperCase()
  const ticketRef = command.match(TICKET_REF)?.[1]?.toUpperCase()
  const updateVerb = /\b(cancel|mark|set|change|update|move|modify|close|resolve|reopen|ship|deliver|fail|edit)\b/.test(text)

  if (/\border\b/.test(text) && updateVerb && !/\b(find|show|list|investigate|analy[sz]e|explain)\b/.test(text)) {
    const target = /\bcancel/.test(text)
      ? "cancelled"
      : /\bship/.test(text)
        ? "shipped"
        : /\bdeliver/.test(text)
          ? "delivered"
          : /\bprocess/.test(text)
            ? "processing"
            : /\bfail/.test(text)
              ? "failed"
              : (ORDER_STATUSES.find((status) => new RegExp(`\\b${status}\\b`).test(text)) ?? null)
    // "Cancel Ravi's order", "cancel the order for Ravi Patel": a customer to resolve to one order before planning.
    const customer = orderRef ? null : customerNameIn(command)
    const missing = [
      ...(orderRef || customer ? [] : ["Which order? Give its number, for example SO-10042."]),
      ...(target ? [] : ["Which status should the order move to (processing, shipped, delivered, cancelled or failed)?"]),
    ]
    return build({
      objective: orderRef && target ? `Change order ${orderRef} to ${target}` : customer && target ? `Change ${customer}'s open order to ${target}` : "Change an order's status",
      module: "orders",
      operation: "update",
      entities: orderRef ? [{ type: "order", reference: orderRef }] : customer ? [{ type: "customer", reference: customer }] : [],
      targetStatus: target,
      expectedOutput: "confirmation",
      missingInformation: missing,
      requiredPermissions: ["orders:update"],
      riskLevel: target === "cancelled" || target === "failed" ? "high" : "medium",
      confidence: missing.length ? 0.5 : 0.9,
    })
  }

  if (/\bticket\b/.test(text) && updateVerb && !/\b(find|show|list)\b/.test(text)) {
    const target = /\bclose/.test(text)
      ? "closed"
      : /\bresolve/.test(text)
        ? "resolved"
        : /\breopen/.test(text)
          ? "open"
          : (TICKET_STATUSES.find((status) => new RegExp(`\\b${status.replace("_", "[ _]")}\\b`).test(text)) ?? null)
    const missing = [
      ...(ticketRef ? [] : ["Which ticket? Give its number, for example TCK-1042."]),
      ...(target ? [] : ["Which status should the ticket move to (open, in progress, waiting, resolved or closed)?"]),
    ]
    return build({
      objective: ticketRef && target ? `Change ticket ${ticketRef} to ${target}` : "Change a support ticket's status",
      module: "tickets",
      operation: "update",
      entities: ticketRef ? [{ type: "ticket", reference: ticketRef }] : [],
      targetStatus: target,
      expectedOutput: "confirmation",
      missingInformation: missing,
      requiredPermissions: ["tickets:update"],
      riskLevel: target === "closed" ? "medium" : "low",
      confidence: missing.length ? 0.5 : 0.9,
    })
  }

  // --- Inventory: low stock, restocking -------------------------------------
  const restock = /\b(restock|reorder|replenish)\w*/.test(text)
  if (restock || /\blow[-\s](stock|inventory)\b|\b(running|run)\s+(low|out)\b|\bout\s+of\s+stock\b/.test(text)) {
    const createTasks = restock && /\b(create|make|open|raise|add|generate|schedule)\b|\btasks?\b/.test(text)
    return build({
      objective: `${createTasks ? "Find products with low inventory and create restocking tasks" : "Find products with low inventory"}${categoryIn(command).known ? ` in ${categoryIn(command).known}` : ""}`,
      module: "inventory",
      operation: "search",
      additionalOperations: createTasks ? ["create"] : wantsExport ? ["export"] : [],
      filters: { lowStockOnly: true, category: categoryIn(command).known },
      expectedOutput: createTasks ? "confirmation" : "records",
      constraints: createTasks ? ["One restock task per product; skip products that already have an open restock task"] : [],
      requiredPermissions: createTasks ? ["inventory:read", "tasks:create", "inventory:write"] : ["inventory:read"],
      riskLevel: createTasks ? "medium" : "low",
      confidence: 0.92,
    })
  }

  // --- Products: compare best sellers ---------------------------------------
  if (/\b(compare|comparison|best[-\s]selling|highest[-\s]selling|top[-\s]selling|best\s+sellers?|top\s+products?)\b/.test(text) && /\b(products?|items?|sellers?|skus?|selling)\b/.test(text)) {
    return build({
      objective: `Compare the ${count ?? 3} highest-selling products`,
      module: "products",
      operation: "compare",
      filters: { dateRange },
      limit: Math.min(Math.max(count ?? 3, 2), 10),
      expectedOutput: "comparison",
      requiredPermissions: ["products:read"],
      riskLevel: "low",
      confidence: 0.9,
    })
  }

  // --- Reports ---------------------------------------------------------------
  if (/\breport\b/.test(text) && /\b(generate|create|build|make|prepare|produce|run)\b|\bmonthly\b|\bsales\b/.test(text)) {
    const period = /\b(last|previous|past)\s+month\b/.test(text) ? "last_month" : "this_month"
    return build({
      objective: `Generate the monthly sales report for ${period === "last_month" ? "last month" : "this month"}${wantsExport ? " and export it as CSV" : ""}`,
      module: "reports",
      operation: "report",
      additionalOperations: wantsExport ? ["export"] : [],
      filters: { dateRange: { preset: period, from: null, to: null } },
      expectedOutput: "report",
      requiredPermissions: wantsExport ? ["reports:generate", "reports:read", "data:export"] : ["reports:generate"],
      riskLevel: "low",
      confidence: 0.9,
    })
  }

  // --- Orders ----------------------------------------------------------------
  if (/\borders?\b/.test(text)) {
    const investigate = /\b(investigate|analy[sz]e|explain|why|causes?|reasons?|root\s+cause|diagnos\w*)\b/.test(text)
    if (investigate && /\bfail/.test(text)) {
      return build({
        objective: "Investigate failed orders and explain their causes",
        module: "orders",
        operation: "analyze",
        filters: { status: ["failed"], dateRange },
        expectedOutput: "analysis",
        requiredPermissions: ["orders:read"],
        riskLevel: "low",
        confidence: 0.9,
      })
    }
    const statuses = ORDER_STATUSES.filter((status) => new RegExp(`\\b${status}\\b`).test(text) || (status === "failed" && /\b(fail(ing|ures?)?|unsuccessful)\b/.test(text)))
    const channels = channelsIn(text)
    const customer = customerNameIn(command)
    const amount = amountIn(command)
    return build({
      objective: `Show ${statuses.length ? statuses.join(" and ") + " " : ""}${channels.length ? channels.join("/") + " channel " : ""}orders${customer ? ` for ${customer}` : ""}${wantsExport ? " and export them as CSV" : ""}`,
      module: "orders",
      operation: "search",
      additionalOperations: wantsExport ? ["export"] : [],
      entities: customer ? [{ type: "customer", reference: customer }] : [],
      filters: { status: statuses.length ? statuses : null, dateRange, channel: channels.length ? channels : null, minAmountCents: amount?.minAmountCents ?? null, maxAmountCents: amount?.maxAmountCents ?? null },
      limit: count,
      expectedOutput: wantsExport ? "csv" : "records",
      requiredPermissions: wantsExport ? ["orders:read", "data:export"] : ["orders:read"],
      riskLevel: "low",
      confidence: statuses.length || dateRange ? 0.9 : 0.75,
    })
  }

  // --- Customers with unresolved tickets / tickets ---------------------------
  const ticketsMentioned = /\b(tickets?|support|complaints?|cases?)\b/.test(text)
  const ticketPriorities = TICKET_PRIORITIES.filter((priority) => new RegExp(`\\b${priority}\\b`).test(text))
  if (/\b(customers?|clients?|accounts?)\b/.test(text) && ticketsMentioned && !(ticketPriorities.length && /\btickets?\b/.test(text))) {
    return build({
      objective: "Find customers with unresolved support tickets",
      module: "customers",
      operation: "search",
      additionalOperations: wantsExport ? ["export"] : [],
      filters: { status: ["unresolved"] },
      expectedOutput: wantsExport ? "csv" : "records",
      requiredPermissions: wantsExport ? ["customers:read", "tickets:read", "data:export"] : ["customers:read", "tickets:read"],
      riskLevel: "low",
      confidence: 0.9,
    })
  }
  if (ticketsMentioned && /\b(find|show|list|which|what|open|unresolved|urgent|high|pending)\b/.test(text) && !/\b(go\s+to|navigate)\b/.test(text)) {
    const priorities = ticketPriorities
    const customer = customerNameIn(command, "tickets?|cases?|complaints?")
    const unresolved = /\b(unresolved|open|outstanding|pending|active)\b/.test(text)
    const statuses = TICKET_STATUSES.filter((status) => status !== "open" && new RegExp(`\\b${status.replace("_", "[ _]")}\\b`).test(text))
    return build({
      objective: `Find ${unresolved ? "unresolved " : ""}${priorities.length ? priorities.join("/") + " priority " : ""}support tickets${customer ? ` for ${customer}` : ""}`,
      module: "tickets",
      operation: "search",
      additionalOperations: wantsExport ? ["export"] : [],
      entities: customer ? [{ type: "customer", reference: customer }] : [],
      filters: { status: unresolved ? ["unresolved"] : statuses.length ? statuses : null, priority: priorities.length ? priorities : null },
      expectedOutput: wantsExport ? "csv" : "records",
      requiredPermissions: wantsExport ? ["tickets:read", "data:export"] : ["tickets:read"],
      riskLevel: "low",
      confidence: 0.85,
    })
  }

  // --- Transactions ------------------------------------------------------------
  if (/\b(transactions?|payments?|charges?|refunds?)\b/.test(text)) {
    const statuses = (["failed", "succeeded", "pending", "refunded"] as const).filter((status) =>
      status === "failed" ? /\b(fail\w*|declined|unsuccessful|bounced?|rejected)\b/.test(text) : status === "succeeded" ? /\b(succeeded|successful|completed|paid)\b/.test(text) : new RegExp(`\\b${status}\\b`).test(text)
    )
    const investigate = /\b(why|analy[sz]e|investigate|explain|causes?|reasons?|breakdown|patterns?)\b/.test(text)
    if (investigate && statuses.includes("failed")) {
      return build({
        objective: `Analyze failed transactions${dateRange ? "" : " from the last 30 days"}`,
        module: "transactions",
        operation: "analyze",
        filters: { status: ["failed"], dateRange: dateRange ?? { preset: "last_30_days", from: null, to: null } },
        expectedOutput: "analysis",
        requiredPermissions: ["transactions:read"],
        riskLevel: "low",
        confidence: 0.88,
      })
    }
    const methods = paymentMethodsIn(text)
    const customer = customerNameIn(command, "transactions?|payments?|charges?|refunds?")
    const amount = amountIn(command)
    return build({
      objective: `Find ${statuses.length ? statuses.join(" and ") + " " : ""}${methods.length ? methods.join("/").replace("_", " ") + " " : ""}transactions${customer ? ` for ${customer}` : ""}${wantsExport ? " and export them as CSV" : ""}`,
      module: "transactions",
      operation: "search",
      additionalOperations: wantsExport ? ["export"] : [],
      entities: customer ? [{ type: "customer", reference: customer }] : [],
      filters: { status: statuses.length ? [...statuses] : null, dateRange, method: methods.length ? methods : null, minAmountCents: amount?.minAmountCents ?? null, maxAmountCents: amount?.maxAmountCents ?? null },
      expectedOutput: wantsExport ? "csv" : "records",
      requiredPermissions: wantsExport ? ["transactions:read", "data:export"] : ["transactions:read"],
      riskLevel: "low",
      confidence: statuses.length || dateRange ? 0.92 : 0.75,
    })
  }

  // --- Customers ---------------------------------------------------------------
  if (/\b(customers?|clients?)\b/.test(text) && /\b(find|show|list|which|who|at[-\s]risk|churn\w*)\b/.test(text)) {
    return build({
      objective: wantsExport ? "Export customers as CSV" : "Show customers",
      module: "customers",
      operation: "search",
      additionalOperations: wantsExport ? ["export"] : [],
      filters: { status: /\bat[-\s]risk\b/.test(text) ? ["at_risk"] : /\bchurn/.test(text) ? ["churned"] : null, segment: segmentsIn(text).length ? segmentsIn(text) : null },
      expectedOutput: wantsExport ? "csv" : "records",
      requiredPermissions: ["customers:read"],
      riskLevel: "low",
      confidence: 0.75,
    })
  }

  // --- Dashboard range -----------------------------------------------------------
  if (/\b(dashboard|overview|metrics|kpis?)\b/.test(text) && dateRange) {
    return build({
      objective: `Show the overview for ${dateRange.preset.replaceAll("_", " ")}`,
      module: "dashboard",
      operation: "navigate",
      filters: { dateRange },
      expectedOutput: "navigation",
      requiredPermissions: ["dashboard:read"],
      riskLevel: "low",
      confidence: 0.85,
    })
  }

  // --- Plain navigation --------------------------------------------------------
  if (/\b(go\s+to|open|navigate|take\s+me|show(\s+me)?|view)\b/.test(text)) {
    const page = PAGE_WORDS.find(([pattern]) => pattern.test(text))?.[1]
    if (page) {
      return build({
        objective: `Open ${page}`,
        module: "dashboard",
        operation: "navigate",
        filters: { search: page },
        expectedOutput: "navigation",
        requiredPermissions: [],
        riskLevel: "low",
        confidence: 0.8,
      })
    }
  }

  return clarification(command, `${UNSUPPORTED} ${SUGGESTIONS}`)
}

/** True when the rule interpreter found no supported operation (as opposed to a missing detail). */
export function isUnsupported(intent: Intent): boolean {
  return intent.needsClarification && (intent.clarificationQuestion ?? "").startsWith(UNSUPPORTED)
}
