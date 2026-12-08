import { formatNumber, formatPercent } from "@/kit/data/format"
import type { WorkflowMetrics } from "@/lib/queries/overview"

/**
 * The caption under the run count. It states the completed count itself: a bare
 * "100% completed" next to "10 runs" read as ten completed runs, while the rate
 * only covers finished runs (denied, clarifying and active runs are not finished).
 */
export function workflowCaption(rangeLabel: string, w: Pick<WorkflowMetrics, "runs" | "completed" | "finished" | "completionRate">): string {
  if (w.runs === 0) return `None started, ${rangeLabel.toLowerCase()}`
  const completed = `${formatNumber(w.completed)} of ${formatNumber(w.runs)} completed`
  return `${rangeLabel}, ${completed}${w.completionRate === null || w.finished === w.runs ? "" : ` (${formatPercent(w.completionRate)} of ${formatNumber(w.finished)} finished)`}`
}
