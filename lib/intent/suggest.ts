import { listTools } from "@/lib/tools/registry"
import { requiredPermissions, type AnyTool } from "@/lib/tools/types"

/** Permissions a tool needs whatever its input; tools whose extra permissions depend on the input fall back to their base set. */
function basePermissions(tool: AnyTool): string[] {
  try {
    return requiredPermissions(tool, {})
  } catch {
    return tool.permissions
  }
}

const words = (text: string) => new Set(text.toLowerCase().match(/[a-z]{4,}/g) ?? [])

/**
 * Objectives the user could run instead, taken from the registered tools'
 * own examples, limited to tools the user's role may run, and ranked by how
 * many words they share with what was asked.
 */
export function suggestIntents(command: string, permissions: ReadonlySet<string>, count = 3): string[] {
  const asked = words(command)
  const candidates = listTools()
    .map((tool, index) => ({ tool, index }))
    .filter(({ tool }) => tool.example && basePermissions(tool).every((permission) => permissions.has(permission)))
    .map(({ tool, index }) => ({ example: tool.example!, index, score: [...words(tool.example!)].filter((word) => asked.has(word)).length }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
  return [...new Set(candidates.map((candidate) => candidate.example))].slice(0, count)
}
