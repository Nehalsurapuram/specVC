import { createHash } from "node:crypto"

import { writeAudit } from "@/lib/audit"
import { missingPermissions } from "@/lib/auth/actor"
import type { Database } from "@/lib/db/client"
import { classifyError, WorkflowError } from "@/lib/workflow/errors"

import { checkPostcondition } from "./postcondition"
import { getTool } from "./registry"
import { needsConfirmation, requiredPermissions, type Actor, type AnyTool, type ToolEffects } from "./types"

export interface DirectResult {
  output: unknown
  effects: ToolEffects
  verification: { ok: boolean; message: string } | null
}

/**
 * Runs one registered tool for a direct UI action (a button on a module page),
 * with the same server-side guarantees as a workflow step: permission check,
 * input validation, preconditions, verification and an audit record. Tools
 * that need confirmation require `confirmed: true`, which the UI sends only
 * after its own confirmation dialog.
 */
export async function runToolDirect(db: Database, actor: Actor, name: string, rawInput: unknown, options: { confirmed?: boolean } = {}): Promise<DirectResult> {
  const tool: AnyTool | undefined = getTool(name)
  if (!tool) throw new WorkflowError("tool_unavailable", `No tool named ${name}.`)
  const started = Date.now()
  const parsed = tool.inputSchema.safeParse(rawInput)
  if (!parsed.success) throw new WorkflowError("invalid_arguments", parsed.error.issues.map((issue: { path: PropertyKey[]; message: string }) => `${issue.path.join(".") || "input"}: ${issue.message}`).join("; "))
  const input = parsed.data
  const base = { actor, source: "ui" as const, tool: tool.name, params: input }

  const missing = missingPermissions(actor, requiredPermissions(tool, input))
  if (missing.length) {
    await writeAudit(db, { ...base, action: "tool.denied", status: "denied", permissionDecision: "denied", error: { kind: "permission_denied", missing } })
    throw new WorkflowError("permission_denied", `Your role (${actor.role}) is missing ${missing.join(", ")}.`, { missing })
  }
  const confirmationNeeded = needsConfirmation(tool, input)
  if (confirmationNeeded && !options.confirmed) throw new WorkflowError("precondition_failed", "This change needs confirmation.", { confirmationRequired: true })

  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), tool.timeoutMs)
  const ctx = {
    db,
    actor,
    idempotencyKey: `ui:${actor.id}:${tool.name}:${createHash("sha256").update(JSON.stringify(input)).digest("hex").slice(0, 24)}:${Math.floor(started / 1000)}`,
    now: new Date(),
    signal: controller.signal,
    log: () => {},
  }
  try {
    if (tool.preconditions) {
      const check = await tool.preconditions(input, ctx)
      if (!check.ok) throw new WorkflowError(check.kind ?? "precondition_failed", check.reason ?? "A precondition failed.")
    }
    const { output, effects } = await tool.execute(input, ctx)
    const verification = tool.kind === "write" ? await checkPostcondition(tool, input, output, ctx) : tool.verify ? await tool.verify(input, output, ctx) : null
    await writeAudit(db, {
      ...base,
      action: tool.kind === "write" ? "record.updated" : "tool.executed",
      status: verification && !verification.ok ? "failure" : "success",
      permissionDecision: "allowed",
      confirmationStatus: confirmationNeeded ? "approved" : "not_required",
      previousState: effects.previousState,
      newState: effects.newState,
      durationMs: Date.now() - started,
    })
    if (verification && !verification.ok) {
      // The re-read did not find what the write promised: undo it rather than leave a half-applied change.
      const undone = tool.compensate ? await tool.compensate(input, output, ctx) : null
      if (undone) await writeAudit(db, { ...base, action: "record.rolled_back", status: "success", permissionDecision: "allowed", params: { reason: verification.message }, newState: undone.restored ?? null })
      throw new WorkflowError("verification_failed", `${verification.message}. The change was undone${undone ? `: ${undone.summary}` : "."}`, { expected: verification.expected, actual: verification.actual })
    }
    return { output, effects, verification: verification ? { ok: verification.ok, message: verification.message } : null }
  } catch (error) {
    const failure = classifyError(error)
    if (failure.kind !== "verification_failed") {
      await writeAudit(db, { ...base, action: "tool.failed", status: "failure", permissionDecision: "allowed", error: failure.toJSON(), durationMs: Date.now() - started })
    }
    throw failure
  } finally {
    clearTimeout(timer)
  }
}

export type { Actor }
