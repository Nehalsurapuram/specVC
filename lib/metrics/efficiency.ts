/**
 * Workflow efficiency: manual baselines (documented estimates, see
 * baselines.ts) against what completed WebIntentOS runs actually took
 * (measured from the workflow, step, confirmation and audit records).
 * Nothing here is invented: an objective with no completed run has no
 * measured figures and no reduction.
 */

export interface EfficiencyInput {
  id: string
  title: string
  manualActions: number
  completedRuns: number
  averageInteractions: number | null
  averageDurationMs: number | null
  averageBackendActions: number | null
  recoveredSteps: number
  recoveredRuns: number
}

export interface EfficiencyRow extends EfficiencyInput {
  /** 1 − intent / manual, from measured interactions; null without completed runs. */
  reduction: number | null
}

export interface EfficiencyTotals {
  measuredObjectives: number
  completedRuns: number
  /** Run-weighted: what the measured runs would have taken by hand. */
  manualInteractions: number
  intentInteractions: number
  reduction: number | null
  averageDurationMs: number | null
  backendActions: number
  recoveredSteps: number
  recoveredRuns: number
}

export function reduction(manual: number, intent: number | null): number | null {
  if (intent === null || manual <= 0) return null
  return 1 - intent / manual
}

export function efficiencyRows(inputs: EfficiencyInput[]): EfficiencyRow[] {
  return inputs.map((input) => ({ ...input, reduction: input.completedRuns > 0 ? reduction(input.manualActions, input.averageInteractions) : null }))
}

export function efficiencyTotals(rows: EfficiencyRow[]): EfficiencyTotals {
  const measured = rows.filter((row) => row.completedRuns > 0 && row.averageInteractions !== null)
  const runs = measured.reduce((sum, row) => sum + row.completedRuns, 0)
  const manual = measured.reduce((sum, row) => sum + row.manualActions * row.completedRuns, 0)
  const intent = measured.reduce((sum, row) => sum + (row.averageInteractions ?? 0) * row.completedRuns, 0)
  const timed = measured.filter((row) => row.averageDurationMs !== null)
  const timedRuns = timed.reduce((sum, row) => sum + row.completedRuns, 0)
  return {
    measuredObjectives: measured.length,
    completedRuns: runs,
    manualInteractions: manual,
    intentInteractions: Math.round(intent),
    reduction: runs > 0 ? reduction(manual, intent) : null,
    averageDurationMs: timedRuns > 0 ? timed.reduce((sum, row) => sum + (row.averageDurationMs ?? 0) * row.completedRuns, 0) / timedRuns : null,
    backendActions: Math.round(measured.reduce((sum, row) => sum + (row.averageBackendActions ?? 0) * row.completedRuns, 0)),
    recoveredSteps: rows.reduce((sum, row) => sum + row.recoveredSteps, 0),
    recoveredRuns: rows.reduce((sum, row) => sum + row.recoveredRuns, 0),
  }
}
