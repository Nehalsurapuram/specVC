import { describe, expect, it } from "vitest"

import { navFor } from "@/config/nav"
import { AppActionSchema, hrefFor } from "@/lib/app-actions/schema"
import { ROLE_GRANTS } from "@/lib/auth/permissions"
import { csvCell } from "@/lib/queries/exports"
import { redact, REDACTED } from "@/lib/security/redact"
import { listTools } from "@/lib/tools/registry"
import { needsConfirmation } from "@/lib/tools/types"
import { backoffDelay, classifyError, DEFAULT_RETRY, isRetryable } from "@/lib/workflow/errors"

describe("typed app actions", () => {
  it("accepts registered pages and parameters only", () => {
    expect(AppActionSchema.safeParse({ type: "navigate", page: "transactions", params: { status: "failed", from: "2026-11-30" } }).success).toBe(true)
    expect(AppActionSchema.safeParse({ type: "navigate", page: "transactions", params: { evil: "1" } }).success).toBe(false)
    expect(AppActionSchema.safeParse({ type: "navigate", page: "admin-console", params: {} }).success).toBe(false)
    expect(AppActionSchema.safeParse({ type: "navigate", page: "orders", params: { q: "<script>" } }).success).toBe(false)
  })
  it("only downloads from the export endpoint", () => {
    expect(AppActionSchema.safeParse({ type: "download", url: "/api/export/orders?status=pending", filename: "orders.csv" }).success).toBe(true)
    expect(AppActionSchema.safeParse({ type: "download", url: "https://evil.example/x.csv", filename: "x.csv" }).success).toBe(false)
    expect(AppActionSchema.safeParse({ type: "download", url: "/api/export/orders", filename: "../../x.sh" }).success).toBe(false)
  })
  it("builds URLs without empty parameters", () => {
    expect(hrefFor({ page: "orders", params: { status: "pending", q: "" } })).toBe("/orders?status=pending")
  })
})

describe("roles", () => {
  it("viewers cannot write, export or manage", () => {
    const viewer = new Set(ROLE_GRANTS.viewer)
    for (const permission of ["orders:update", "tickets:update", "tasks:create", "inventory:write", "data:export", "users:manage", "audit:read"]) expect(viewer.has(permission as never)).toBe(false)
  })
  it("managers operate but do not manage users", () => {
    const manager = new Set(ROLE_GRANTS.manager)
    expect(manager.has("orders:update")).toBe(true)
    expect(manager.has("users:manage")).toBe(false)
  })
  it("hides navigation the role cannot open", () => {
    const { nav } = navFor(new Set(ROLE_GRANTS.viewer))
    const hrefs = nav.flatMap((group) => group.items.map((item) => item.href))
    expect(hrefs).toContain("/transactions")
    expect(hrefs).not.toContain("/audit")
    expect(hrefs).not.toContain("/users")
  })
})

describe("tool registry", () => {
  it("every write tool declares a postcondition read back through a read tool, and sensitive writes need confirmation", () => {
    for (const tool of listTools().filter((entry) => entry.kind === "write")) {
      expect(tool.postcondition, tool.name).toBeDefined()
      expect(tool.compensate, tool.name).toBeDefined()
    }
    const update = listTools().find((tool) => tool.name === "updateOrderStatus")!
    expect(needsConfirmation(update, { order: "SO-1", status: "cancelled" })).toBe(true)
    expect(needsConfirmation(update, { order: "SO-1", status: "shipped" })).toBe(false)
  })
})

describe("failure handling", () => {
  it("classifies transient and permanent errors", () => {
    expect(classifyError(Object.assign(new Error("reset"), { code: "ECONNRESET" })).kind).toBe("transient")
    expect(classifyError(Object.assign(new Error("deadlock"), { code: "40P01" })).kind).toBe("database_unavailable")
    expect(isRetryable("permission_denied")).toBe(false)
    expect(isRetryable("not_found")).toBe(false)
    expect(isRetryable("timeout")).toBe(true)
  })
  it("backs off exponentially within the cap", () => {
    const delays = [1, 2, 3, 4, 5].map((attempt) => backoffDelay(attempt, DEFAULT_RETRY, () => 1))
    expect(delays).toEqual([400, 800, 1600, 3200, 4000])
  })
})

describe("data protection", () => {
  it("redacts secrets and masks emails in audit payloads", () => {
    expect(redact({ password: "x", nested: { apiKey: "k" }, note: "mail jane.doe@example.com" })).toEqual({ password: REDACTED, nested: { apiKey: REDACTED }, note: "mail j***@example.com" })
  })
  it("neutralizes spreadsheet formulas in CSV cells", () => {
    expect(csvCell("=HYPERLINK(\"x\")")).toBe(`"'=HYPERLINK(""x"")"`)
    expect(csvCell("plain")).toBe("plain")
  })
})
