import { ORDER_STATUSES, TRANSACTION_STATUSES } from "@/lib/domain/vocab"

import { interpretWithRules, parseDateRange } from "./rules"

/**
 * Context-aware follow-ups. A command such as "Export them as CSV", "Only the
 * last 30 days" or "Cancel the first one" means nothing on its own; with the
 * user's previous workflow it does. This module rewrites such a command into a
 * standalone one, deterministically, before it is interpreted. The rewrite is
 * stored with the workflow and shown to the user, so it is never hidden.
 *
 * The previous workflow is loaded on the server and must belong to the user;
 * records are only ever taken from that workflow's own stored step outputs.
 * The rewritten command then goes through the normal path: injection
 * screening, interpretation, planning against the tool registry, permission
 * checks and confirmation.
 */

export type RecordType = "order" | "ticket"

export interface FollowUpContext {
  workflowId: string
  /** The previous command, as the user typed it (or as it was resolved, if it was itself a follow-up). */
  command: string
  objective: string
  /** Records the previous run returned, in the order it returned them. */
  records: { type: RecordType; reference: string }[]
}

export type FollowUpResolution =
  | { kind: "standalone" }
  | { kind: "resolved"; command: string; note: string; reference?: string }
  | { kind: "ambiguous"; question: string }

const EXPLICIT_REF = /\b(SO|TCK)-\d{3,8}\b/i
const UPDATE_VERB = /\b(cancel|mark|set|change|update|move|close|resolve|reopen|ship|deliver|fail)\b/i
const ORDINAL = /\b(?:the\s+)?(first|second|third|fourth|fifth|last|top|1st|2nd|3rd|4th|5th)\s+(one|order|ticket|result|record)\b/i
const DEICTIC = /\b(?:(?:that|this|the\s+same)\s+(order|ticket|one)|it)\b/i
const COLLECTION = /\b(them|those|these|the\s+results?|that\s+list|this\s+list|the\s+same|the\s+ones?|ones)\b/i
const LEAD = /^(now|also|then|and|next|only|just|instead|but|same)\b/i

const ORDINAL_INDEX: Record<string, number | "last"> = { first: 0, top: 0, "1st": 0, second: 1, "2nd": 1, third: 2, "3rd": 2, fourth: 3, "4th": 3, fifth: 4, "5th": 4, last: "last" }

/** Date phrases the rule interpreter reads; removed from the previous command when the follow-up sets a new range. */
const DATE_PHRASES = [
  /\b(?:from|in|over|for|during)?\s*(?:the\s+)?(?:last|past|previous|recent)\s+\w+\s+days?\b/gi,
  /\b(?:from|in|over|for|during)?\s*(?:the\s+)?(?:this|last|past|previous|current)\s+(?:month|week|quarter)\b/gi,
  /\b(?:from|in|for)?\s*(?:today|yesterday)\b/gi,
  /\bmonth[-\s]to[-\s]date\b/gi,
  /\b(?:from|between)?\s*\d{4}-\d{2}-\d{2}\s*(?:to|and|-)\s*\d{4}-\d{2}-\d{2}\b/gi,
]
const STATUS_WORDS = [...new Set<string>([...ORDER_STATUSES, ...TRANSACTION_STATUSES])]

function statusWords(text: string): string[] {
  return STATUS_WORDS.filter((status) => new RegExp(`\\b${status}\\b`, "i").test(text))
}

function tidy(text: string): string {
  return text.replace(/\s{2,}/g, " ").replace(/\s+([.,])/g, "$1").trim()
}

/** Finds SO-/TCK- numbers in stored step outputs, in order, without duplicates. */
export function recordsFromOutputs(outputs: unknown[]): FollowUpContext["records"] {
  const seen = new Set<string>()
  const records: FollowUpContext["records"] = []
  const visit = (value: unknown, depth: number) => {
    if (depth > 6 || value === null || typeof value !== "object") return
    if (Array.isArray(value)) {
      for (const item of value.slice(0, 200)) visit(item, depth + 1)
      return
    }
    const number = (value as { number?: unknown }).number
    if (typeof number === "string") {
      const reference = number.toUpperCase()
      const type: RecordType | null = /^SO-\d+$/.test(reference) ? "order" : /^TCK-\d+$/.test(reference) ? "ticket" : null
      if (type && !seen.has(reference)) {
        seen.add(reference)
        records.push({ type, reference })
      }
    }
    for (const child of Object.values(value)) visit(child, depth + 1)
  }
  for (const output of outputs) visit(output, 0)
  return records
}

function resolveRecord(command: string, context: FollowUpContext): FollowUpResolution | null {
  if (EXPLICIT_REF.test(command) || !UPDATE_VERB.test(command)) return null
  const ordinal = command.match(ORDINAL)
  const deictic = ordinal ? null : command.match(DEICTIC)
  if (!ordinal && !deictic) return null

  const noun = (ordinal?.[2] ?? deictic?.[1] ?? "").toLowerCase()
  const wanted: RecordType | null = noun === "order" ? "order" : noun === "ticket" ? "ticket" : /\b(ship|deliver|cancel)\b/i.test(command) ? "order" : /\b(close|resolve|reopen)\b/i.test(command) ? "ticket" : null
  const candidates = context.records.filter((record) => !wanted || record.type === wanted)
  if (candidates.length === 0) {
    return { kind: "ambiguous", question: `Your previous run ("${context.objective}") returned no ${wanted ?? "order or ticket"} to refer to. Name it by number, for example ${wanted === "ticket" ? "TCK-1042" : "SO-10042"}.` }
  }

  let index: number
  if (ordinal) {
    const position = ORDINAL_INDEX[ordinal[1].toLowerCase()]
    index = position === "last" ? candidates.length - 1 : position
    if (index >= candidates.length) {
      return { kind: "ambiguous", question: `Your previous run returned only ${candidates.length} ${wanted ?? "record"}${candidates.length === 1 ? "" : "s"}. Which one do you mean?` }
    }
  } else {
    if (candidates.length > 1) {
      return { kind: "ambiguous", question: `Your previous run returned ${candidates.length} records (${candidates.slice(0, 3).map((record) => record.reference).join(", ")}${candidates.length > 3 ? ", …" : ""}). Which one? Say "the first one" or give its number.` }
    }
    index = 0
  }
  const record = candidates[index]
  const phrase = (ordinal ?? deictic)![0]
  return {
    kind: "resolved",
    command: tidy(command.replace(phrase, `${record.type} ${record.reference}`)),
    note: `"${phrase.trim()}" refers to ${record.type} ${record.reference} from your previous run.`,
    reference: record.reference,
  }
}

/**
 * Rewrites a follow-up command into a standalone one using the previous
 * workflow. A command that already stands on its own is left alone.
 */
export function resolveFollowUp(command: string, context: FollowUpContext): FollowUpResolution {
  const record = resolveRecord(command, context)
  if (record) return record

  // A command the interpreter understands without context is not a follow-up, even if it says "them".
  if (!interpretWithRules(command).needsClarification) return { kind: "standalone" }
  const refersBack = COLLECTION.test(command) || LEAD.test(command.trim())
  if (!refersBack && !parseDateRange(command) && statusWords(command).length === 0) return { kind: "standalone" }

  let base = context.command
  const changes: string[] = []
  if (parseDateRange(command)) {
    for (const pattern of DATE_PHRASES) base = base.replace(pattern, " ")
    changes.push("a new date range")
  }
  const newStatuses = statusWords(command)
  if (newStatuses.length) {
    for (const status of statusWords(base)) base = base.replace(new RegExp(`\\b${status}\\b`, "gi"), " ")
    changes.push(`status ${newStatuses.join(", ")}`)
  }
  const combined = tidy(`${tidy(base).replace(/[.!?\s]+$/, "")}. ${command}`)
  const resolved = interpretWithRules(combined)
  if (resolved.needsClarification) return { kind: "standalone" }
  return {
    kind: "resolved",
    command: combined.slice(0, 500),
    note: `Continues your previous run ("${context.objective}")${changes.length ? ` with ${changes.join(" and ")}` : ""}.`,
  }
}
