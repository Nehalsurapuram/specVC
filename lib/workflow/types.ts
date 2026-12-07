import { z } from "zod"

import { RISK_LEVELS } from "@/lib/db/schema"

/**
 * A validated, executable plan. Stored as workflows.plan; every step names a
 * registered tool and carries the input the engine will validate again
 * against that tool's schema right before it runs.
 *
 * Step inputs may contain references to earlier outputs:
 *   { "$ref": "s1.ids" }                     the value at that path
 *   { "$ref": "s2.products.*.id" }           "*" maps over an array
 *   { "$ref": "s1.ids", "join": "," }        an array joined into a string (page parameters)
 * A reference must name a step the current step depends on. The engine
 * resolves references from stored outputs; the model never sees records.
 */

export const STEP_KEY = /^s\d{1,2}$/

export const PlanStepSchema = z.object({
  id: z.string().regex(STEP_KEY),
  tool: z.string().min(1).max(60),
  title: z.string().max(120),
  input: z.record(z.string(), z.unknown()),
  dependsOn: z.array(z.string().regex(STEP_KEY)).max(8),
  reason: z.string().max(200),
  risk: z.enum(RISK_LEVELS),
  requiredPermissions: z.array(z.string()),
  requiresConfirmation: z.boolean(),
  expectedResult: z.string().max(240),
  /** If this input field resolves to an empty array, the step is skipped (nothing to act on). */
  skipIfEmpty: z.string().max(40).nullable().default(null),
})

export const PlanSchema = z.object({
  steps: z.array(PlanStepSchema).max(12),
  /** "template": built by the deterministic planner; "llm": the model's proposal, validated. */
  source: z.enum(["template", "llm"]),
  /** What the optimizer changed, shown in the Studio. */
  optimizations: z.array(z.string()),
  riskLevel: z.enum(RISK_LEVELS),
  requiredPermissions: z.array(z.string()),
  /** Longest dependency chain: the number of sequential rounds the engine needs. */
  depth: z.number().int().min(0),
  /** The plan as drafted (template or model proposal), before the optimizer: shown next to the result in the Studio. Absent on older runs. */
  before: z.object({ steps: z.number().int().min(0), depth: z.number().int().min(0) }).optional(),
})

export type PlanStep = z.infer<typeof PlanStepSchema>
export type Plan = z.infer<typeof PlanSchema>

export interface RefValue {
  $ref: string
  join?: string
}

export function isRef(value: unknown): value is RefValue {
  return typeof value === "object" && value !== null && !Array.isArray(value) && typeof (value as { $ref?: unknown }).$ref === "string"
}

/** Every reference inside an input, with the top-level field it sits in. */
export function collectRefs(input: Record<string, unknown>): { field: string; ref: RefValue }[] {
  const found: { field: string; ref: RefValue }[] = []
  const walk = (field: string, value: unknown) => {
    if (isRef(value)) found.push({ field, ref: value })
    else if (Array.isArray(value)) value.forEach((item) => walk(field, item))
    else if (typeof value === "object" && value !== null) Object.values(value).forEach((item) => walk(field, item))
  }
  for (const [field, value] of Object.entries(input)) walk(field, value)
  return found
}

export function parseRef(ref: string): { step: string; path: string[] } | null {
  const [step, ...path] = ref.split(".")
  if (!step || !STEP_KEY.test(step) || path.length === 0 || path.some((segment) => !/^([A-Za-z][A-Za-z0-9]{0,40}|\*)$/.test(segment))) return null
  return { step, path }
}

function readPath(value: unknown, path: string[]): unknown {
  if (path.length === 0) return value
  const [head, ...rest] = path
  if (head === "*") return Array.isArray(value) ? value.map((item) => readPath(item, rest)) : undefined
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined
  if (!Object.prototype.hasOwnProperty.call(value, head)) return undefined
  return readPath((value as Record<string, unknown>)[head], rest)
}

/** Replaces references with values from completed dependency outputs. Throws on a dangling reference. */
export function resolveRefs(input: Record<string, unknown>, outputs: ReadonlyMap<string, unknown>): Record<string, unknown> {
  const resolve = (value: unknown): unknown => {
    if (isRef(value)) {
      const parsed = parseRef(value.$ref)
      if (!parsed || !outputs.has(parsed.step)) throw new Error(`Reference ${value.$ref} has no completed source step.`)
      const resolved = readPath(outputs.get(parsed.step), parsed.path)
      if (resolved === undefined) throw new Error(`Reference ${value.$ref} did not resolve to a value.`)
      if (value.join !== undefined) return Array.isArray(resolved) ? resolved.map(String).join(value.join) : String(resolved)
      return resolved
    }
    if (Array.isArray(value)) return value.map(resolve)
    if (typeof value === "object" && value !== null) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, resolve(item)]))
    return value
  }
  return resolve(input) as Record<string, unknown>
}
