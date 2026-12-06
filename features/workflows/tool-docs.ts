import "server-only"

import { z } from "zod"

import { listTools } from "@/lib/tools/registry"
import type { AnyTool } from "@/lib/tools/types"
import type { RetryPolicy } from "@/lib/workflow/errors"

/**
 * Documentation for every registered tool, read from the registry itself:
 * nothing here is written by hand, so the page cannot drift from the code.
 * Input-dependent rules (confirmation, risk, permissions) are described by
 * calling the tool's own rule with each value of its enum fields.
 */

export interface SchemaField {
  name: string
  type: string
  required: boolean
  nullable: boolean
  enumValues: string[] | null
  defaultValue: string | null
  constraints: string[]
  children: SchemaField[]
}

export interface ToolDoc {
  name: string
  title: string
  description: string
  module: string
  kind: AnyTool["kind"]
  risk: string
  riskRule: string | null
  permissions: string[]
  inputPermissionRule: string | null
  confirmation: string
  confirmationAlways: boolean
  confirmationConditional: boolean
  retry: RetryPolicy
  timeoutMs: number
  verifies: boolean
  compensates: boolean
  fields: SchemaField[]
}

type Json = Record<string, unknown>

const isObject = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value)

function resolve(schema: unknown, root: Json): Json {
  if (!isObject(schema)) return {}
  const ref = schema.$ref
  if (typeof ref === "string" && ref.startsWith("#/$defs/")) {
    const defs = isObject(root.$defs) ? root.$defs : {}
    return resolve(defs[ref.slice("#/$defs/".length)], root)
  }
  return schema
}

/** Splits `anyOf: [X, null]` into X plus a nullable flag. */
function unwrapNullable(schema: Json, root: Json): { schema: Json; nullable: boolean } {
  const options = Array.isArray(schema.anyOf) ? schema.anyOf.map((option) => resolve(option, root)) : null
  if (!options) return { schema, nullable: false }
  const rest = options.filter((option) => option.type !== "null")
  if (rest.length === 1) return { schema: { ...rest[0], default: schema.default }, nullable: rest.length < options.length }
  return { schema, nullable: rest.length < options.length }
}

function typeName(schema: Json, root: Json): string {
  if (schema.const !== undefined) return JSON.stringify(schema.const)
  if (Array.isArray(schema.enum)) return "enum"
  if (Array.isArray(schema.anyOf)) {
    return schema.anyOf
      .map((option) => resolve(option, root))
      .filter((option) => option.type !== "null")
      .map((option) => typeName(option, root))
      .join(" | ")
  }
  const type = schema.type
  if (type === "array") {
    const items = resolve(schema.items, root)
    return Array.isArray(items.enum) ? "enum[]" : `${typeName(items, root)}[]`
  }
  if (type === "object") {
    if (isObject(schema.properties)) return "object"
    if (schema.additionalProperties !== undefined) {
      const value = resolve(schema.additionalProperties, root)
      return `record<string, ${typeName(value, root)}>`
    }
    return "object"
  }
  if (typeof type === "string") return type
  if (Array.isArray(type)) return type.join(" | ")
  return "any"
}

function constraintsOf(schema: Json, root: Json): string[] {
  const out: string[] = []
  const range = (min: unknown, max: unknown, unit: string) => {
    if (typeof min === "number" && typeof max === "number") out.push(`${min}–${max}${unit}`)
    else if (typeof min === "number") out.push(`≥ ${min}${unit}`)
    else if (typeof max === "number") out.push(`≤ ${max}${unit}`)
  }
  range(schema.minimum, schema.maximum, "")
  range(schema.minLength, schema.maxLength, " chars")
  range(schema.minItems, schema.maxItems, " items")
  if (typeof schema.pattern === "string") out.push("pattern")
  if (schema.type === "array") {
    const items = resolve(schema.items, root)
    if (typeof items.pattern === "string") out.push("items match a pattern")
  }
  return out
}

function enumOf(schema: Json, root: Json): string[] | null {
  if (Array.isArray(schema.enum)) return schema.enum.map(String)
  if (schema.type === "array") {
    const items = resolve(schema.items, root)
    if (Array.isArray(items.enum)) return items.enum.map(String)
  }
  return null
}

function fieldsOf(schema: Json, root: Json, depth: number): SchemaField[] {
  const properties = isObject(schema.properties) ? schema.properties : {}
  const required = new Set(Array.isArray(schema.required) ? schema.required.map(String) : [])
  return Object.entries(properties).map(([name, raw]) => {
    const { schema: field, nullable } = unwrapNullable(resolve(raw, root), root)
    const hasDefault = Object.prototype.hasOwnProperty.call(resolve(raw, root), "default")
    return {
      name,
      type: typeName(field, root),
      // An input field with a default may be left out.
      required: required.has(name) && !hasDefault,
      nullable,
      enumValues: enumOf(field, root),
      defaultValue: hasDefault ? JSON.stringify(resolve(raw, root).default) : null,
      constraints: constraintsOf(field, root),
      children: depth < 2 && field.type === "object" && isObject(field.properties) ? fieldsOf(field, root, depth + 1) : [],
    }
  })
}

/** The top-level enum fields, as probes for input-dependent rules. */
function enumProbes(fields: SchemaField[]): { field: string; value: string }[] {
  return fields.filter((field) => field.enumValues && !field.type.endsWith("[]")).flatMap((field) => field.enumValues!.map((value) => ({ field: field.name, value })))
}

function attempt<T>(run: () => T): T | undefined {
  try {
    return run()
  } catch {
    return undefined
  }
}

function list(values: string[]): string {
  return values.length <= 1 ? (values[0] ?? "") : `${values.slice(0, -1).join(", ")} or ${values.at(-1)}`
}

function describeConfirmation(tool: AnyTool, fields: SchemaField[]): { text: string; always: boolean; conditional: boolean } {
  const rule = tool.requiresConfirmation
  if (typeof rule === "boolean") return { text: rule ? "Always asks for approval" : "Never", always: rule, conditional: false }
  const byField = new Map<string, string[]>()
  for (const probe of enumProbes(fields)) {
    if (attempt(() => rule({ [probe.field]: probe.value }))) byField.set(probe.field, [...(byField.get(probe.field) ?? []), probe.value])
  }
  if (byField.size === 0) return { text: "Depends on the input", always: false, conditional: true }
  return { text: `When ${[...byField].map(([field, values]) => `${field} is ${list(values)}`).join("; ")}`, always: false, conditional: true }
}

function describeRisk(tool: AnyTool, fields: SchemaField[]): string | null {
  const rule = tool.inputRisk
  if (!rule) return null
  const raised = new Map<string, string[]>()
  for (const probe of enumProbes(fields)) {
    const level = attempt(() => rule({ [probe.field]: probe.value }))
    if (level && level !== tool.risk) raised.set(`${level}|${probe.field}`, [...(raised.get(`${level}|${probe.field}`) ?? []), probe.value])
  }
  if (raised.size === 0) return "Varies with the input"
  return [...raised].map(([key, values]) => `${key.split("|")[0]} when ${key.split("|")[1]} is ${list(values)}`).join("; ")
}

function describeInputPermissions(tool: AnyTool, fields: SchemaField[]): string | null {
  const rule = tool.inputPermissions
  if (!rule) return null
  const byField = new Map<string, Set<string>>()
  for (const probe of enumProbes(fields)) {
    const permissions = attempt(() => rule({ [probe.field]: probe.value, params: {} })) ?? []
    const set = byField.get(probe.field) ?? new Set<string>()
    permissions.forEach((permission) => set.add(permission))
    byField.set(probe.field, set)
  }
  const parts = [...byField].filter(([, set]) => set.size > 0)
  if (parts.length === 0) return "Plus permissions that depend on the input"
  return parts.map(([field, set]) => `Plus the permission of the chosen ${field}: ${[...set].sort().join(", ")}`).join("; ")
}

export function toolDocs(): ToolDoc[] {
  return listTools().map((tool) => {
    const root = z.toJSONSchema(tool.inputSchema, { io: "input", unrepresentable: "any" }) as Json
    const fields = fieldsOf(root, root, 0)
    const confirmation = describeConfirmation(tool, fields)
    return {
      name: tool.name,
      title: tool.title,
      description: tool.description,
      module: tool.module,
      kind: tool.kind,
      risk: tool.risk,
      riskRule: describeRisk(tool, fields),
      permissions: tool.permissions,
      inputPermissionRule: describeInputPermissions(tool, fields),
      confirmation: confirmation.text,
      confirmationAlways: confirmation.always,
      confirmationConditional: confirmation.conditional,
      retry: tool.retry,
      timeoutMs: tool.timeoutMs,
      verifies: typeof tool.verify === "function",
      compensates: typeof tool.compensate === "function",
      fields,
    }
  })
}

/** Tools grouped by module, in registry order. */
export function toolDocsByModule(): { module: string; tools: ToolDoc[] }[] {
  const groups = new Map<string, ToolDoc[]>()
  for (const doc of toolDocs()) groups.set(doc.module, [...(groups.get(doc.module) ?? []), doc])
  return [...groups].map(([module, tools]) => ({ module, tools }))
}
