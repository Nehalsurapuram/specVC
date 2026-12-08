/** Ends a fragment with exactly one full stop: a reason or expected result may already end with one ("…purchasing work."). */
export function sentence(text: string): string {
  const trimmed = text.trim().replace(/[.\s]+$/, "")
  return trimmed ? `${trimmed}.` : ""
}
