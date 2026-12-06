import { formatDate } from "@/kit/data/format"

/** "Oct 20, 2026, 4:05 PM": the kit's "datetime" style has no year, records need one. */
export function dateTime(value: string | Date): string {
  return `${formatDate(value)}, ${formatDate(value, "time")}`
}

export function plural(count: number, noun: string, many = `${noun}s`): string {
  return `${count.toLocaleString("en-US")} ${count === 1 ? noun : many}`
}
