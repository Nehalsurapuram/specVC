import { ZodError } from "zod"

/**
 * Every failure the engine can meet, classified once so the retry policy,
 * the audit trail and the UI all agree on what happened and what to do next.
 */
export const ERROR_KINDS = [
  "invalid_arguments",
  "missing_information",
  "permission_denied",
  "precondition_failed",
  "not_found",
  "timeout",
  "transient",
  "database_unavailable",
  "tool_unavailable",
  "verification_failed",
  "interpretation_failed",
  "conflict",
  "cancelled",
  "internal",
] as const

export type ErrorKind = (typeof ERROR_KINDS)[number]

/**
 * Transient kinds are retried with backoff; everything else fails the step at once.
 * A failed postcondition is not retried by re-running the write: the engine re-reads
 * once (read-after-write lag) and then rolls back (lib/workflow/engine.ts).
 */
const RETRYABLE: ReadonlySet<ErrorKind> = new Set(["timeout", "transient", "database_unavailable"])

export interface SerializedError {
  kind: ErrorKind
  message: string
  retryable: boolean
  details?: unknown
}

export class WorkflowError extends Error {
  readonly kind: ErrorKind
  readonly details?: unknown

  constructor(kind: ErrorKind, message: string, details?: unknown) {
    super(message)
    this.name = "WorkflowError"
    this.kind = kind
    this.details = details
  }

  get retryable(): boolean {
    return RETRYABLE.has(this.kind)
  }

  toJSON(): SerializedError {
    return { kind: this.kind, message: this.message, retryable: this.retryable, ...(this.details === undefined ? {} : { details: this.details }) }
  }
}

export function isRetryable(kind: ErrorKind): boolean {
  return RETRYABLE.has(kind)
}

/** Postgres SQLSTATE classes and driver codes that mean "try again later". */
const TRANSIENT_DB_CODES = new Set(["40001", "40P01", "55P03", "57P01", "57P02", "57P03", "53300", "08000", "08001", "08003", "08004", "08006"])
const TRANSIENT_NET_CODES = new Set(["ECONNRESET", "ECONNREFUSED", "ETIMEDOUT", "EPIPE", "ENOTFOUND", "EAI_AGAIN", "UND_ERR_SOCKET", "UND_ERR_CONNECT_TIMEOUT"])

function codeOf(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined
  const direct = (error as { code?: unknown }).code
  if (typeof direct === "string") return direct
  const cause = (error as { cause?: unknown }).cause
  return cause && cause !== error ? codeOf(cause) : undefined
}

/** Turns anything thrown into a classified WorkflowError. */
export function classifyError(error: unknown): WorkflowError {
  if (error instanceof WorkflowError) return error
  if (error instanceof ZodError) {
    return new WorkflowError(
      "invalid_arguments",
      "The arguments did not match the tool's schema.",
      error.issues.map((issue) => ({ path: issue.path.join("."), message: issue.message }))
    )
  }
  const code = codeOf(error)
  if (code && TRANSIENT_DB_CODES.has(code)) return new WorkflowError("database_unavailable", "The database was temporarily unavailable.", { code })
  if (code && TRANSIENT_NET_CODES.has(code)) return new WorkflowError("transient", "A network call failed temporarily.", { code })
  if (code === "23505") return new WorkflowError("conflict", "A record with the same unique key already exists.", { code })
  if (code === "23503" || code === "23514" || code === "22P02") return new WorkflowError("invalid_arguments", "The database rejected the values.", { code })
  if (error instanceof Error && error.name === "AbortError") return new WorkflowError("cancelled", "The step was cancelled.")
  const message = error instanceof Error ? error.message : String(error)
  return new WorkflowError("internal", message || "Unexpected error.")
}

export interface RetryPolicy {
  /** Total attempts including the first. 1 means never retry. */
  maxAttempts: number
  baseDelayMs: number
  maxDelayMs: number
}

export const DEFAULT_RETRY: RetryPolicy = { maxAttempts: 3, baseDelayMs: 400, maxDelayMs: 4000 }
export const NO_RETRY: RetryPolicy = { maxAttempts: 1, baseDelayMs: 0, maxDelayMs: 0 }

/**
 * Bounded exponential backoff: base * 2^(attempt-1), capped at maxDelayMs,
 * with up to 20% jitter. `attempt` is the attempt that just failed (1-based).
 */
export function backoffDelay(attempt: number, policy: RetryPolicy, random: () => number = Math.random): number {
  const exponential = policy.baseDelayMs * 2 ** Math.max(0, attempt - 1)
  const capped = Math.min(policy.maxDelayMs, exponential)
  return Math.round(capped * (0.8 + 0.2 * random()))
}

/** The recovery options the UI offers for a failed step, by kind. */
export function recoveryOptions(kind: ErrorKind): string[] {
  switch (kind) {
    case "permission_denied":
      return ["Ask an admin for the required permission", "Rephrase the objective as a read-only request"]
    case "missing_information":
    case "invalid_arguments":
      return ["Edit the command with the missing details and run it again"]
    case "precondition_failed":
    case "not_found":
      return ["Check that the records still exist and are in the expected state", "Run the workflow again"]
    case "conflict":
      return ["Refresh the data; another change landed first", "Run the workflow again"]
    case "verification_failed":
      return ["Check the record on its page; the change was undone", "Run the command again"]
    case "interpretation_failed":
      return ["Try again in a moment", "Rephrase the objective"]
    case "cancelled":
      return ["Run the workflow again"]
    default:
      return ["Retry the failed step", "Roll back completed changes", "Run the workflow again later"]
  }
}
