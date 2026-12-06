/**
 * A small fixed-window limiter for sign-in attempts, kept in process memory.
 * It slows down password guessing on one instance; a multi-instance deployment
 * should put a shared limiter (for example at the edge) in front as well.
 */
const windows = new Map<string, { count: number; resetAt: number }>()

export function hitRateLimit(key: string, limit: number, windowMs: number, now = Date.now()): boolean {
  const current = windows.get(key)
  if (!current || current.resetAt <= now) {
    windows.set(key, { count: 1, resetAt: now + windowMs })
    if (windows.size > 10_000) {
      for (const [entry, value] of windows) if (value.resetAt <= now) windows.delete(entry)
    }
    return false
  }
  current.count += 1
  return current.count > limit
}

export function clearRateLimit(key: string) {
  windows.delete(key)
}
