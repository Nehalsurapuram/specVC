import "server-only"

import { errorFields, logEvent } from "@/lib/observability/log"
import { detectInjection, normalizeCommand } from "@/lib/security/injection"

import { describeModelFailure, interpretWithModel, InterpreterUnavailable, modelSetupProblem, type ConfiguredModel } from "./llm"
import { clarification, interpretWithRules } from "./rules"
import type { Intent, ProposedStep } from "./schema"

export interface InterpretResult {
  command: string
  intent: Intent
  proposedPlan: ProposedStep[]
  /** "rules" or "llm:<provider>:<model>". */
  interpreter: string
  /** Why the model was not used, when one is configured. */
  fallbackReason: string | null
  /** Set when the command was refused as an injection attempt. */
  injection: string[] | null
  /** Set when the command was a follow-up, rewritten with the user's previous workflow (lib/intent/follow-up.ts). */
  followUp?: FollowUp | null
}

export interface FollowUp {
  fromWorkflowId: string
  /** The standalone command that was interpreted in place of the one typed. */
  resolvedCommand: string
  note: string
}

/**
 * Turns a raw command into a validated intent. The command is normalized and
 * screened first; a flagged command is never sent to the model and becomes a
 * clarification the user has to rephrase.
 */
export interface InterpretOptions {
  /** Overrides the model from the environment (tests use a scripted model; null forces the rule interpreter). */
  model?: ConfiguredModel | null
}

export async function interpret(raw: string, signal?: AbortSignal, options: InterpretOptions = {}): Promise<InterpretResult> {
  const command = normalizeCommand(raw)
  if (!command) return { command, intent: clarification("", "Describe what you want to accomplish."), proposedPlan: [], interpreter: "rules", fallbackReason: null, injection: null }

  const injection = detectInjection(command)
  if (injection.flagged) {
    return {
      command,
      intent: clarification(command, `This request was not run because it ${injection.reasons.join(" and ")}. Describe the business outcome you want instead, for example "Show pending orders".`),
      proposedPlan: [],
      interpreter: "rules",
      fallbackReason: null,
      injection: injection.reasons,
    }
  }

  try {
    const { interpretation, label } = await interpretWithModel(command, signal, options.model)
    return { command, intent: interpretation.intent, proposedPlan: interpretation.proposedPlan, interpreter: label, fallbackReason: null, injection: null }
  } catch (error) {
    // No provider asked for (AI_PROVIDER unset or "none") is the deterministic mode, not a failure. A provider
    // that is set up incompletely, or a call that failed, is shown on the interpretation card and logged.
    const reason = error instanceof InterpreterUnavailable ? modelSetupProblem() : describeModelFailure(error)
    if (reason) logEvent("warn", "intent.model_fallback", { reason, ...(error instanceof InterpreterUnavailable ? {} : errorFields(error)) })
    return { command, intent: interpretWithRules(command), proposedPlan: [], interpreter: "rules", fallbackReason: reason, injection: null }
  }
}
