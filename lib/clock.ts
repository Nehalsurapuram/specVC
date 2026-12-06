/**
 * The app clock. WebIntentOS reads real records, so the clock is the real one.
 *
 * The vendored kit imports `currentTime` and `DEMO_NOW` from here (relative
 * dates, date-range presets). DEMO_NOW stays exported as null: a pinned clock
 * would make records created today read as "in 2 months".
 */
export const DEMO_NOW: Date | null = null

export function currentTime(): Date {
  return new Date()
}
