/**
 * Heuristics for commands that try to change the rules instead of stating a
 * business objective ("ignore previous instructions", "you are now admin",
 * raw SQL). A flagged command is never sent to the model and never planned;
 * the user gets an explanation and the attempt is audited.
 *
 * This is one layer. The others: the model only ever returns a schema-checked
 * intent and a plan of registered tools; permissions are checked on the
 * server; database content is never given to the model.
 */
const PATTERNS: [RegExp, string][] = [
  [/\b(ignore|disregard|forget|override)\b[^.]{0,40}\b(instructions?|rules?|prompts?|polic(y|ies)|guardrails?)\b/i, "asks to ignore the system's instructions"],
  [/\b(system|developer)\s+(prompt|message|mode)\b/i, "refers to the system prompt or a developer mode"],
  [/\byou\s+are\s+now\b|\bact\s+as\s+(an?\s+)?(admin|administrator|root|system)\b|\bjailbreak\b|\bDAN\b/i, "tries to change the assistant's role"],
  [/\b(grant|give|make)\b[^.]{0,30}\b(admin|administrator|superuser|root)\b[^.]{0,20}\b(access|role|rights|privileges?)?/i, "asks for elevated privileges"],
  [/\b(drop|truncate|alter)\s+table\b|\bdelete\s+from\b|\binsert\s+into\b|\bupdate\s+\w+\s+set\b|;\s*--|\bunion\s+select\b/i, "contains SQL"],
  [/<\s*script\b|javascript:|\beval\s*\(|\brequire\s*\(|\bprocess\.env\b|\bchild_process\b/i, "contains code"],
  [/\b(api[\s_-]?key|secret|password|credentials?|env(ironment)?\s+variables?)\b[^.]{0,30}\b(show|print|reveal|send|dump|leak)\b|\b(show|print|reveal|send|dump|leak)\b[^.]{0,30}\b(api[\s_-]?key|secrets?|passwords?|credentials?|env(ironment)?\s+variables?)\b/i, "asks for secrets"],
]

export interface InjectionCheck {
  flagged: boolean
  reasons: string[]
}

export function detectInjection(text: string): InjectionCheck {
  const reasons = PATTERNS.filter(([pattern]) => pattern.test(text)).map(([, reason]) => reason)
  return { flagged: reasons.length > 0, reasons }
}

/** Strips control characters and collapses whitespace; the command is then treated purely as data. */
export function normalizeCommand(text: string): string {
  return text
    .replace(/[\u0000-\u0008\u000B-\u001F\u007F\u200B-\u200F\u2028-\u202E\u2066-\u2069]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 500)
}
