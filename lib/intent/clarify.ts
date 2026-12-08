import type { Permission } from "@/lib/auth/permissions"
import type { Database } from "@/lib/db/client"
import { ORDER_STATUSES } from "@/lib/db/schema"
import { getTool } from "@/lib/tools/registry"
import { requiredPermissions, type Actor } from "@/lib/tools/types"

import { reportPeriodIn, unappliedConditions } from "./conditions"
import { resolveDateRange } from "./dates"
import { isUnsupported } from "./rules"
import type { Clarification, ClarificationField, DateRange, Intent, IntentPatch } from "./schema"
import { suggestIntents } from "./suggest"

/**
 * Decides, before planning, whether the server must ask instead of guess:
 *
 * a. a named entity matches more than one record (two customers called Ravi);
 *    names are resolved with the registered lookup tool, never by the model;
 * b. a required parameter is missing (an export of a large set with no filter);
 * c. a period is ambiguous ("last month": the calendar month or 30 days?) and it
 *    affects a write or an export;
 * d. the interpretation's confidence is below the threshold;
 * e. a report period other than this month or last month (reports cover one calendar month);
 * f. a condition no registered tool can apply (an amount, a country, a segment
 *    outside Customers...): asked about, never silently dropped;
 * g. a customer named in a search: resolved to exactly one customer id.
 *
 * Unsupported requests get three suggested objectives from the tool registry.
 * Fields the user already answered are not asked again.
 */

export const CONFIDENCE_THRESHOLD = 0.6
/** An export of more rows than this, with no status or period, asks which ones first. */
export const LARGE_EXPORT = 500

export interface Resolved {
  intent: Intent
  clarification: Clarification | null
  /** Option value → what it changes. Stored with the workflow, applied on the server when the user answers. */
  resolutions: Record<string, IntentPatch>
  /** Lookups the server ran to resolve entities, for the audit trail. */
  lookups: { tool: string; input: unknown; matches: number }[]
}

export interface ResolveContext {
  db: Database
  actor: Actor
  now: Date
  /** The command as typed, for phrases the intent does not keep ("last month"). */
  command: string
  /** Fields the user already answered for this workflow. */
  answered: ClarificationField[]
}

const ask = (question: string, field: ClarificationField, options: { label: string; value: string; patch: IntentPatch }[] = []) => ({
  clarification: { needed: true as const, question, field, options: options.map(({ label, value }) => ({ label: label.slice(0, 160), value })) },
  resolutions: Object.fromEntries(options.map((option) => [option.value, option.patch])),
})

const money = (cents: number) => (cents / 100).toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 })

/** Runs a registered read tool for the resolver, with the same permission check a workflow step gets. Null when the role may not run it. */
async function readTool<T>(ctx: ResolveContext, name: string, rawInput: Record<string, unknown>): Promise<T | null> {
  const tool = getTool(name)
  if (!tool || tool.kind !== "read") return null
  const input = tool.inputSchema.parse(rawInput)
  if (requiredPermissions(tool, input).some((permission) => !ctx.actor.permissions.has(permission))) return null
  const controller = new AbortController()
  const { output } = await tool.execute(input, { db: ctx.db, actor: ctx.actor, idempotencyKey: `resolve:${ctx.actor.id}:${name}`, now: ctx.now, signal: controller.signal, log: () => {} })
  return output as T
}

/** The write permission an update intent needs, to deny before asking questions about a change the role cannot make. */
export function writePermission(intent: Intent): Permission | null {
  if (intent.operation === "update" && intent.module === "orders") return "orders:update"
  if (intent.operation === "update" && intent.module === "tickets") return "tickets:update"
  return null
}

const AMBIGUOUS_MONTH = /\b(last|past|previous)\s+month\b/i

export async function resolveIntent(original: Intent, ctx: ResolveContext): Promise<Resolved> {
  let intent = original
  const lookups: Resolved["lookups"] = []
  const done = (clarification: Clarification | null = null, resolutions: Record<string, IntentPatch> = {}, next?: Intent): Resolved => ({ intent: next ?? intent, clarification, resolutions, lookups })
  const answered = new Set(ctx.answered)

  // Unsupported: refuse, and offer three things the registry can do for this role.
  if (isUnsupported(intent)) {
    const suggestions = suggestIntents(ctx.command, ctx.actor.permissions)
    const { clarification, resolutions } = ask(
      `I can't do "${ctx.command.slice(0, 120)}" with the registered tools, so nothing was run. Try one of these instead:`,
      "objective",
      suggestions.map((suggestion, index) => ({ label: suggestion, value: `suggestion-${index + 1}`, patch: { command: suggestion } }))
    )
    return done(clarification, resolutions)
  }

  // Missing details the interpreter already named.
  if (intent.needsClarification) {
    const question = intent.clarificationQuestion ?? intent.missingInformation[0] ?? "Please add more detail."
    if (intent.module === "orders" && intent.operation === "update" && intent.entities.some((entity) => entity.type === "order" || entity.type === "customer") && !intent.targetStatus) {
      const { clarification, resolutions } = ask(question, "status", ["processing", "shipped", "delivered", "cancelled", "failed"].map((status) => ({ label: `Mark it ${status}`, value: status, patch: { targetStatus: status } })))
      return done(clarification, resolutions)
    }
    return done({ needed: true, question, field: intent.module === "orders" && intent.operation === "update" ? "order" : "details", options: [] })
  }

  // (e) Reports cover one calendar month. A named month maps to this or last month; any other period is asked about.
  if (intent.module === "reports") {
    const named = reportPeriodIn(ctx.command, ctx.now)
    const preset = intent.filters.dateRange?.preset ?? null
    const label = (offset: number) => new Date(Date.UTC(ctx.now.getUTCFullYear(), ctx.now.getUTCMonth() + offset, 1)).toLocaleString("en-US", { month: "long", year: "numeric", timeZone: "UTC" })
    const unsupported = named.other ?? (preset && preset !== "this_month" && preset !== "last_month" ? preset.replaceAll("_", " ") : null)
    if (unsupported && !named.preset && !answered.has("dateRange")) {
      const option = (value: "this_month" | "last_month", text: string) => ({ label: text, value, patch: { filters: { dateRange: { preset: value, from: null, to: null } } } })
      const { clarification, resolutions } = ask(`Sales reports cover one calendar month, so "${unsupported}" cannot be reported on as asked. Nothing was run. Which month do you want?`, "dateRange", [option("this_month", `This month (${label(0)}, month to date)`), option("last_month", `Last month (${label(-1)})`)])
      return done(clarification, resolutions)
    }
    const period = named.preset ?? (preset === "last_month" ? "last_month" : "this_month")
    if (period !== preset) {
      const objective = intent.objective.replace(/\b(this|last) month\b/, period === "last_month" ? "last month" : "this month")
      intent = { ...intent, objective, filters: { ...intent.filters, dateRange: { preset: period, from: null, to: null } } }
    }
  }

  // (f) A condition the plan would not apply: ask before running a broader query than the one requested.
  const unapplied = unappliedConditions(ctx.command, intent)
  if (unapplied.length) {
    const list = unapplied.map((condition) => condition.phrase).join("; ")
    if (!answered.has("conditions")) {
      const suggestions = suggestIntents(ctx.command, ctx.actor.permissions, 2).filter((suggestion) => suggestion !== intent.objective)
      const { clarification, resolutions } = ask(
        `I can't apply ${unapplied.length === 1 ? "this condition" : "these conditions"} with the registered tools: ${list}. Running without ${unapplied.length === 1 ? "it" : "them"} would return more records than you asked for, so nothing was run yet.`,
        "conditions",
        [
          { label: `Run "${intent.objective}" without: ${list}`, value: "without-conditions", patch: { confirm: true } },
          ...suggestions.map((suggestion, index) => ({ label: suggestion, value: `suggestion-${index + 1}`, patch: { command: suggestion } })),
        ]
      )
      return done(clarification, resolutions)
    }
    // The user chose to run without them: say so in the objective and constraints, so the result is never read as filtered.
    const note = `Not applied (no tool supports it): ${list}`
    if (!intent.constraints.includes(note)) {
      intent = { ...intent, objective: `${intent.objective} (without: ${list})`.slice(0, 300), constraints: [...intent.constraints, note.slice(0, 160)].slice(-6) }
    }
  }

  // (g) A customer named in a search ("Ravi Patel's orders"): one customer id, or a question.
  const named = intent.entities.find((entity) => entity.type === "customer")
  if (named && intent.operation !== "update" && ["orders", "transactions", "tickets"].includes(intent.module) && !/^cus_[a-z0-9]{3,32}$/.test(named.reference)) {
    const found = await readTool<{ matches: { customerId: string; name: string; company: string }[] }>(ctx, "lookupCustomers", { name: named.reference.slice(0, 60) })
    if (found) lookups.push({ tool: "lookupCustomers", input: { name: named.reference }, matches: found.matches.length })
    const matches = found?.matches ?? []
    const withId = (id: string) => [...intent.entities.filter((entity) => entity.type !== "customer"), { type: "customer" as const, reference: id }]
    if (matches.length === 1) {
      intent = { ...intent, entities: withId(matches[0].customerId), objective: intent.objective.includes(matches[0].name) ? intent.objective : `${intent.objective} (${matches[0].name})`.slice(0, 300) }
    } else if (matches.length === 0) {
      return done({ needed: true, question: found ? `No customer matches "${named.reference}". Which customer do you mean? Give their name as it appears on the Customers page.` : "Your role cannot look up customers by name. Open the customer's record and filter from there.", field: "customer", options: [] })
    } else {
      const { clarification, resolutions } = ask(
        `${matches.length} customers match "${named.reference}". Which one?`,
        "customer",
        matches.slice(0, 6).map((match) => ({ label: `${match.name} (${match.company})`, value: match.customerId, patch: { entities: [{ type: "customer", reference: match.customerId }] } }))
      )
      return done(clarification, resolutions)
    }
  }

  // (a) A customer named instead of an order: resolve the name to exactly one open order.
  const customer = intent.entities.find((entity) => entity.type === "customer")
  if (intent.module === "orders" && intent.operation === "update" && customer && !intent.entities.some((entity) => entity.type === "order")) {
    const found = await readTool<{ matches: { customerId: string; name: string; company: string; openOrders: { number: string; status: string; totalCents: number }[] }[] }>(ctx, "lookupCustomers", { name: customer.reference })
    if (found) lookups.push({ tool: "lookupCustomers", input: { name: customer.reference }, matches: found.matches.length })
    const candidates = (found?.matches ?? []).flatMap((match) => match.openOrders.map((order) => ({ match, order })))
    if (candidates.length === 1) {
      const [{ order }] = candidates
      return done(null, {}, { ...intent, entities: [...intent.entities.filter((entity) => entity.type !== "customer"), { type: "order", reference: order.number }], objective: `Change order ${order.number} to ${intent.targetStatus}` })
    }
    if (candidates.length === 0) {
      const question = !found
        ? "Which order? Give its number, for example SO-10042."
        : found.matches.length === 0
          ? `No customer named "${customer.reference}" was found. Which order do you mean? Give its number, for example SO-10042.`
          : `${found.matches.map((match) => match.name).join(" and ")} ${found.matches.length === 1 ? "has" : "have"} no open orders to change. Which order do you mean?`
      return done({ needed: true, question, field: "order", options: [] })
    }
    const customers = new Set(candidates.map(({ match }) => match.customerId)).size
    const question =
      customers > 1
        ? `${customers} customers match "${customer.reference}", each with an open order. Which order should be ${intent.targetStatus}?`
        : `${candidates[0].match.name} has ${candidates.length} open orders. Which one should be ${intent.targetStatus}?`
    const { clarification, resolutions } = ask(
      question,
      "order",
      candidates.slice(0, 6).map(({ match, order }) => ({
        label: `${match.name} (${match.company}) · ${order.number} · ${order.status} · ${money(order.totalCents)}`,
        value: order.number,
        patch: { entities: [{ type: "order", reference: order.number }] },
      }))
    )
    return done(clarification, resolutions)
  }

  const exporting = intent.operation === "export" || intent.additionalOperations.includes("export")
  const writing = intent.operation === "update" || intent.operation === "create" || intent.additionalOperations.includes("create")

  // (c) "Last month" decides which rows are written or exported: the calendar month or the last 30 days?
  if ((exporting || writing) && intent.module !== "reports" && !answered.has("dateRange") && AMBIGUOUS_MONTH.test(ctx.command)) {
    const option = (preset: DateRange["preset"], name: string) => {
      const range = resolveDateRange({ preset, from: null, to: null }, ctx.now)
      return { label: `${name}: ${range.fromDay} to ${range.toDay}`, value: preset, patch: { filters: { dateRange: { preset, from: null, to: null } } } }
    }
    const { clarification, resolutions } = ask(`"Last month" can mean two periods, and it changes which records are ${exporting ? "exported" : "changed"}. Which one?`, "dateRange", [option("last_month", "The previous calendar month"), option("last_30_days", "The last 30 days")])
    return done(clarification, resolutions)
  }

  // (b) An export of a large set with no status and no period: ask which records first.
  if (exporting && !answered.has("filters") && (intent.module === "orders" || intent.module === "transactions") && !intent.filters.status?.length && !intent.filters.dateRange) {
    const tool = intent.module === "orders" ? "searchOrders" : "searchTransactions"
    const result = await readTool<{ total: number }>(ctx, tool, { limit: 1 })
    if (result && result.total > LARGE_EXPORT) {
      lookups.push({ tool, input: { limit: 1 }, matches: result.total })
      const noun = intent.module
      const statuses = intent.module === "orders" ? ["pending", "failed"] : ["failed", "pending"]
      const { clarification, resolutions } = ask(`That would export all ${result.total.toLocaleString("en-US")} ${noun}. Which ${noun} do you want?`, "filters", [
        ...statuses.map((status) => ({ label: `${status[0].toUpperCase()}${status.slice(1)} ${noun}`, value: `status-${status}`, patch: { filters: { status: [status] } } })),
        { label: `${noun[0].toUpperCase()}${noun.slice(1)} from the last 30 days`, value: "last-30-days", patch: { filters: { dateRange: { preset: "last_30_days", from: null, to: null } } } },
        { label: `All ${result.total.toLocaleString("en-US")} ${noun}`, value: "all", patch: { confirm: true } },
      ])
      return done(clarification, resolutions)
    }
  }

  // (d) A reading the interpreter itself is not sure of.
  if (intent.confidence < CONFIDENCE_THRESHOLD && !answered.has("confirm")) {
    const suggestions = suggestIntents(ctx.command, ctx.actor.permissions, 2).filter((suggestion) => suggestion !== intent.objective)
    const { clarification, resolutions } = ask(`I'm not sure I understood (confidence ${Math.round(intent.confidence * 100)}%). Did you mean "${intent.objective}"?`, "confirm", [
      { label: `Yes: ${intent.objective}`, value: "confirm", patch: { confirm: true } },
      ...suggestions.map((suggestion, index) => ({ label: suggestion, value: `suggestion-${index + 1}`, patch: { command: suggestion } })),
    ])
    return done(clarification, resolutions)
  }

  return done()
}

/** Applies a chosen option, or a parsed free-text answer, to the intent. */
export function applyPatch(intent: Intent, patch: IntentPatch): Intent {
  const entities = patch.entities ? [...intent.entities.filter((entity) => !patch.entities!.some((next) => next.type === entity.type) && !(patch.entities!.some((next) => next.type === "order") && entity.type === "customer")), ...patch.entities] : intent.entities
  const order = entities.find((entity) => entity.type === "order")?.reference
  const customer = entities.find((entity) => entity.type === "customer")?.reference
  const targetStatus = patch.targetStatus ?? intent.targetStatus
  const orderUpdate = intent.module === "orders" && intent.operation === "update"
  // An answer settles one question; an order change may still lack the other detail.
  const missing = orderUpdate
    ? [...(order || customer ? [] : ["Which order? Give its number, for example SO-10042."]), ...(targetStatus ? [] : ["Which status should the order move to (processing, shipped, delivered, cancelled or failed)?"])]
    : []
  return {
    ...intent,
    entities,
    filters: patch.filters ? { ...intent.filters, ...patch.filters } : intent.filters,
    targetStatus,
    objective: orderUpdate && order && targetStatus ? `Change order ${order} to ${targetStatus}` : intent.objective,
    // The user answered: the reading is no longer a guess.
    confidence: Math.max(intent.confidence, patch.confirm ? 1 : CONFIDENCE_THRESHOLD),
    needsClarification: missing.length > 0,
    missingInformation: missing,
    clarificationQuestion: missing[0] ?? null,
  }
}

/**
 * A free-text answer for a structured question, parsed the same way the rule
 * interpreter parses commands. Null when it cannot be read for that field:
 * the caller then re-interprets the command with the answer appended.
 */
export function patchFromText(field: ClarificationField, text: string, parseDateRange: (text: string) => DateRange | null): IntentPatch | null {
  const lower = text.toLowerCase()
  switch (field) {
    case "order": {
      const number = text.match(/\bSO-\d{3,8}\b/i)?.[0]?.toUpperCase()
      return number ? { entities: [{ type: "order", reference: number }] } : null
    }
    case "status": {
      const status = ORDER_STATUSES.find((value) => lower.includes(value)) ?? (/\bcancel/.test(lower) ? "cancelled" : /\bship/.test(lower) ? "shipped" : null)
      return status ? { targetStatus: status } : null
    }
    case "dateRange": {
      if (/\bcalendar\b|\bprevious\s+month\b/.test(lower)) return { filters: { dateRange: { preset: "last_month", from: null, to: null } } }
      const range = parseDateRange(lower)
      return range ? { filters: { dateRange: range } } : null
    }
    case "confirm":
    case "conditions":
      return /^\s*(yes|yep|yeah|correct|right|confirm|ok(ay)?|run\s+(it\s+)?without)\b/.test(lower) ? { confirm: true } : null
    case "customer": {
      const id = text.match(/\bcus_[a-z0-9]{3,32}\b/)?.[0]
      return id ? { entities: [{ type: "customer", reference: id }] } : null
    }
    default:
      return null
  }
}
