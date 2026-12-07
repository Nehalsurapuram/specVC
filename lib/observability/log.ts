import "server-only"

import { redact } from "@/lib/security/redact"

/**
 * Structured server logs: one JSON object per line on stdout/stderr, which
 * Vercel and most log collectors parse into fields. Values pass through the
 * same redaction as the audit trail, so a key or password that ends up in a
 * field is masked. Never log request bodies or database records here.
 */
export type LogLevel = "debug" | "info" | "warn" | "error"

export function logEvent(level: LogLevel, event: string, fields: Record<string, unknown> = {}) {
  if (process.env.NODE_ENV === "test" && level !== "error") return
  const line = JSON.stringify({ ts: new Date().toISOString(), level, event, ...(redact(fields) as Record<string, unknown>) })
  if (level === "error") console.error(line)
  else if (level === "warn") console.warn(line)
  else console.log(line)
}

/** The parts of an error that are safe and useful in a log line. */
export function errorFields(error: unknown): Record<string, unknown> {
  if (error instanceof Error) return { errorName: error.name, errorMessage: error.message.slice(0, 500) }
  return { errorMessage: String(error).slice(0, 500) }
}
