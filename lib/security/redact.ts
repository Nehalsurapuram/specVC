/**
 * Redacts sensitive values before parameters, states or errors are written to
 * the audit trail or execution logs. Keys are matched by name; email addresses
 * anywhere in strings are masked to their first character and domain.
 */
const SENSITIVE_KEY = /pass(word)?|secret|token|api[-_]?key|authori[sz]ation|cookie|session|card(number)?|cvv|cvc|iban|account[-_]?number|ssn|pin$/i
const EMAIL = /([A-Za-z0-9._%+-])[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+\.[A-Za-z]{2,})/g

export const REDACTED = "[redacted]"

export function maskEmails(text: string): string {
  return text.replace(EMAIL, (_match, first: string, domain: string) => `${first}***@${domain}`)
}

export function redact<T>(value: T, depth = 0): T {
  if (depth > 8) return REDACTED as T
  if (typeof value === "string") return maskEmails(value) as T
  if (Array.isArray(value)) return value.map((item) => redact(item, depth + 1)) as T
  if (value && typeof value === "object" && !(value instanceof Date)) {
    const out: Record<string, unknown> = {}
    for (const [key, item] of Object.entries(value as Record<string, unknown>)) {
      out[key] = SENSITIVE_KEY.test(key) ? REDACTED : redact(item, depth + 1)
    }
    return out as T
  }
  return value
}
