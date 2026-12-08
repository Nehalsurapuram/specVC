/**
 * Presentation mode for demos: the Overview's workflow widgets (run count,
 * runs per day, recent intent activity) count only runs started after the
 * moment it was turned on, so earlier test runs do not crowd the dashboard.
 * It is a per-browser cookie read on the server. It filters what the Overview
 * shows and nothing else: Execution History and the append-only audit trail
 * keep every run.
 */
export const PRESENTATION_COOKIE = "wios_presentation_since"

/**
 * The cookie's start time, or null when absent or malformed. The browser writes
 * its own clock, which may run ahead of the server's: a start time in the future
 * means "from now", not "ignore it".
 */
export function parsePresentationSince(value: string | undefined, now = new Date()): Date | null {
  if (!value || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/.test(value)) return null
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return null
  return date.getTime() > now.getTime() ? now : date
}
