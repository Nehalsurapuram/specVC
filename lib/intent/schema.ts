import { z } from "zod"

import { RISK_LEVELS } from "@/lib/db/schema"

/**
 * The structured interpretation of a natural-language objective. Produced by
 * the LLM interpreter (validated against this schema) or by the deterministic
 * rule interpreter. Every field is required and optional values are `null`,
 * so the same schema works with strict structured-output providers.
 *
 * The intent is advisory: the planner turns it into tool calls, and the
 * server decides permissions and risk from the tool registry, never from the
 * model's own `requiredPermissions` or `riskLevel`.
 */

export const MODULES = ["transactions", "customers", "orders", "inventory", "products", "tickets", "reports", "tasks", "dashboard"] as const
export const OPERATIONS = ["search", "analyze", "compare", "create", "update", "report", "export", "navigate"] as const
export const EXPECTED_OUTPUTS = ["records", "analysis", "comparison", "report", "csv", "navigation", "confirmation"] as const
export const DATE_PRESETS = ["today", "yesterday", "last_7_days", "last_30_days", "last_90_days", "this_month", "last_month", "custom"] as const
export const ENTITY_TYPES = ["customer", "order", "product", "transaction", "ticket", "task", "report"] as const

export type IntentModule = (typeof MODULES)[number]
export type IntentOperation = (typeof OPERATIONS)[number]
export type DatePreset = (typeof DATE_PRESETS)[number]

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD")

export const DateRangeSchema = z.object({
  preset: z.enum(DATE_PRESETS),
  /** Only for preset "custom". Inclusive, YYYY-MM-DD. */
  from: isoDate.nullable(),
  to: isoDate.nullable(),
})

export const IntentFiltersSchema = z.object({
  status: z.array(z.string().min(1).max(40)).max(6).nullable(),
  priority: z.array(z.string().min(1).max(20)).max(4).nullable(),
  dateRange: DateRangeSchema.nullable(),
  search: z.string().max(80).nullable(),
  category: z.string().max(60).nullable(),
  /** Inventory: only items at or below their reorder point. */
  lowStockOnly: z.boolean().nullable(),
  minAmountCents: z.number().int().min(0).nullable(),
  maxAmountCents: z.number().int().min(0).nullable(),
  /** Transactions: payment method (card, bank_transfer, wallet). */
  method: z.array(z.string().min(1).max(20)).max(3).nullable(),
  /** Orders: sales channel (web, mobile, partner, sales). */
  channel: z.array(z.string().min(1).max(20)).max(4).nullable(),
  /** Customers: segment (enterprise, mid_market, smb). */
  segment: z.array(z.string().min(1).max(20)).max(3).nullable(),
})

export const IntentSchema = z.object({
  objective: z.string().min(1).max(300).describe("The user's goal restated in one short sentence."),
  module: z.enum(MODULES).describe("The primary application module the objective concerns."),
  operation: z.enum(OPERATIONS).describe("The primary operation."),
  additionalOperations: z.array(z.enum(OPERATIONS)).max(4).describe("Further operations requested in the same objective, e.g. export after search."),
  entities: z
    .array(z.object({ type: z.enum(ENTITY_TYPES), reference: z.string().min(1).max(80) }))
    .max(10)
    .describe("Specific records named by the user, e.g. order SO-10234."),
  filters: IntentFiltersSchema,
  limit: z.number().int().min(1).max(100).nullable().describe("How many records, e.g. 3 for 'the three highest'."),
  /** For update operations: the requested new status. */
  targetStatus: z.string().max(40).nullable(),
  constraints: z.array(z.string().max(160)).max(6).describe("Other conditions stated by the user."),
  expectedOutput: z.enum(EXPECTED_OUTPUTS),
  missingInformation: z.array(z.string().max(200)).max(5).describe("Critical details that are missing and must not be assumed."),
  requiredPermissions: z.array(z.string().max(40)).max(10).describe("Advisory only; the server decides."),
  riskLevel: z.enum(RISK_LEVELS).describe("Advisory only; the server decides."),
  needsClarification: z.boolean(),
  clarificationQuestion: z.string().max(300).nullable(),
  confidence: z.number().min(0).max(1),
})

export type Intent = z.infer<typeof IntentSchema>
export type IntentFilters = z.infer<typeof IntentFiltersSchema>
export type DateRange = z.infer<typeof DateRangeSchema>

export const EMPTY_FILTERS: IntentFilters = {
  status: null,
  priority: null,
  dateRange: null,
  search: null,
  category: null,
  lowStockOnly: null,
  minAmountCents: null,
  maxAmountCents: null,
  method: null,
  channel: null,
  segment: null,
}

/**
 * A question the server asks instead of guessing: which of two matching
 * records, a missing parameter, an ambiguous period, or a low-confidence
 * reading. Options are one-click answers; a free-text answer is also accepted.
 * Either is merged into the original intent and the same workflow is re-planned.
 */
export const ClarificationOptionSchema = z.object({ label: z.string().min(1).max(160), value: z.string().min(1).max(80) })
export const CLARIFICATION_FIELDS = ["objective", "order", "customer", "status", "dateRange", "filters", "conditions", "confirm", "details"] as const
export const ClarificationSchema = z.object({
  needed: z.literal(true),
  question: z.string().min(1).max(400),
  field: z.enum(CLARIFICATION_FIELDS),
  options: z.array(ClarificationOptionSchema).max(6),
})
export type Clarification = z.infer<typeof ClarificationSchema>
export type ClarificationField = (typeof CLARIFICATION_FIELDS)[number]

/** What choosing an option changes in the intent. Kept on the server with the question; the client only sends the option's value. */
export interface IntentPatch {
  entities?: Intent["entities"]
  filters?: Partial<IntentFilters>
  targetStatus?: string
  /** Replace the command and interpret it again (a suggested objective). */
  command?: string
  /** The user confirmed the reading as it is. */
  confirm?: boolean
}

/**
 * A plan step proposed by the LLM. Tool inputs differ per tool, so the model
 * returns them JSON-encoded; the planner parses each against the tool's own
 * Zod schema and discards the proposal if any step is invalid.
 */
export const ProposedStepSchema = z.object({
  id: z.string().regex(/^s\d{1,2}$/),
  tool: z.string().min(1).max(60),
  inputJson: z.string().max(4000),
  dependsOn: z.array(z.string().regex(/^s\d{1,2}$/)).max(8),
  reason: z.string().max(200),
})

export const InterpretationSchema = z.object({
  intent: IntentSchema,
  proposedPlan: z.array(ProposedStepSchema).max(10),
})

export type ProposedStep = z.infer<typeof ProposedStepSchema>
export type Interpretation = z.infer<typeof InterpretationSchema>
