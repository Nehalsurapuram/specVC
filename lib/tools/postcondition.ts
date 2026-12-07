import { WorkflowError } from "@/lib/workflow/errors"

import { getTool } from "./registry"
import { requiredPermissions, type AnyTool, type Postcondition, type ToolContext, type VerificationResult } from "./types"

/**
 * Evaluates a write tool's postcondition: runs the registered read tool it
 * names (permission-checked, schema-validated) and compares the field it
 * reads with the value the write promised.
 */
export async function readPostcondition(postcondition: Postcondition, ctx: ToolContext): Promise<VerificationResult> {
  const reader = getTool(postcondition.read.tool)
  if (!reader || reader.kind !== "read") throw new WorkflowError("tool_unavailable", `Postcondition reader ${postcondition.read.tool} is not a registered read tool.`)
  const input = reader.inputSchema.parse(postcondition.read.input)
  const missing = requiredPermissions(reader, input).filter((permission) => !ctx.actor.permissions.has(permission))
  if (missing.length) throw new WorkflowError("permission_denied", `The change could not be re-read: your role is missing ${missing.join(", ")}.`, { missing })
  const { output } = await reader.execute(input, ctx)
  const actual = postcondition.actual(output)
  const ok = actual === postcondition.expected
  return {
    ok,
    field: postcondition.field,
    expected: postcondition.expected,
    actual,
    message: `Expected: ${postcondition.field} = ${postcondition.expected} · Found: ${postcondition.field} = ${actual}`,
  }
}

/** The postcondition check for a completed write, or null when the tool has nothing to check. */
export async function checkPostcondition(tool: AnyTool, input: unknown, output: unknown, ctx: ToolContext): Promise<VerificationResult | null> {
  const postcondition = tool.postcondition?.(input, output) ?? null
  return postcondition ? readPostcondition(postcondition, ctx) : null
}
