import "server-only"

import { and, asc, eq } from "drizzle-orm"
import { z } from "zod"

import { writeAudit } from "@/lib/audit"
import type { Permission } from "@/lib/auth/permissions"
import { DEMO_ACCOUNTS, demoLoginEnabled } from "@/lib/auth/sign-in"
import type { Database } from "@/lib/db/client"
import * as t from "@/lib/db/schema"
import type { ListResult, ParsedListQuery } from "@/lib/queries/common"
import { getCustomer, listCustomers } from "@/lib/queries/customers"
import { getInventoryItem, listInventory } from "@/lib/queries/inventory"
import { getOrder, listOrders } from "@/lib/queries/orders"
import { getReport, listReports } from "@/lib/queries/reports"
import { getTask, listTasks } from "@/lib/queries/tasks"
import { getTicket, listTickets } from "@/lib/queries/tickets"
import { getTransaction, listTransactions } from "@/lib/queries/transactions"
import { getUser, listUsers } from "@/lib/queries/users"
import { getWorkflowDetail, listAudit, listWorkflows } from "@/lib/queries/workflows"
import { runToolDirect } from "@/lib/tools/run-direct"
import type { Actor } from "@/lib/tools/types"
import { WorkflowError } from "@/lib/workflow/errors"
import { expireStaleApprovals } from "@/lib/workflow/expiry"

import { ApiError } from "./http"

interface ResourceSpec {
  permission: Permission
  list: (db: Database, query: ParsedListQuery, actor: Actor) => Promise<ListResult<unknown>>
  get: (db: Database, id: string, actor: Actor) => Promise<unknown>
  /** Writes go through the tool registry (or an audited admin path), never straight to a table. */
  update?: (db: Database, actor: Actor, id: string, body: unknown) => Promise<unknown>
}

const StatusPatch = z.object({ status: z.string().max(40), reason: z.string().max(200).nullable().optional(), confirmed: z.boolean().optional() })

const UserPatch = z.object({ role: z.enum(t.ROLE_IDS).optional(), status: z.enum(t.USER_STATUSES).optional() }).refine((patch) => patch.role || patch.status, "Nothing to change.")

async function updateUser(db: Database, actor: Actor, id: string, body: unknown) {
  if (!actor.permissions.has("users:manage")) throw new ApiError(403, "permission_denied", "Only administrators can change users.")
  const patch = UserPatch.parse(body)
  if (id === actor.id) throw new ApiError(400, "precondition_failed", "You cannot change your own role or status; ask another administrator.")
  // On a public demo anyone can sign in as the demo administrator; the demo accounts stay as seeded so every visitor's one-click sign-in keeps its role.
  if (demoLoginEnabled() && (Object.values(DEMO_ACCOUNTS) as string[]).includes(id)) {
    throw new ApiError(400, "precondition_failed", "Demo accounts cannot be changed while one-click demo sign-in is on.")
  }
  const before = await getUser(db, id)
  if (!before) throw new ApiError(404, "not_found", "No such user.")
  await db.transaction(async (tx) => {
    // Lock the active administrators first, always in id order, then the target: two administrators
    // demoting each other at once are serialized (no deadlock), and the second sees the first's change.
    const admins = await tx
      .select({ id: t.users.id })
      .from(t.users)
      .where(and(eq(t.users.roleId, "admin"), eq(t.users.status, "active")))
      .orderBy(asc(t.users.id))
      .for("update")
    const [target] = await tx.select({ roleId: t.users.roleId, status: t.users.status }).from(t.users).where(eq(t.users.id, id)).for("update")
    if (!target) throw new ApiError(404, "not_found", "No such user.")
    const removesAnAdmin = target.roleId === "admin" && target.status === "active" && ((patch.role && patch.role !== "admin") || patch.status === "disabled")
    if (removesAnAdmin && !admins.some((admin) => admin.id !== id)) {
      throw new ApiError(400, "precondition_failed", "The last active administrator cannot be demoted or disabled.")
    }
    await tx.update(t.users).set({ ...(patch.role ? { roleId: patch.role } : {}), ...(patch.status ? { status: patch.status } : {}), updatedAt: new Date() }).where(eq(t.users.id, id))
  })
  const after = await getUser(db, id)
  await writeAudit(db, { actor, source: "ui", action: "user.updated", status: "success", permissionDecision: "allowed", params: { userId: id, ...patch }, previousState: { role: before.role, status: before.status }, newState: { role: after?.role, status: after?.status } })
  return after
}

export const RESOURCES: Record<string, ResourceSpec> = {
  transactions: { permission: "transactions:read", list: listTransactions, get: getTransaction },
  customers: { permission: "customers:read", list: listCustomers, get: getCustomer },
  orders: {
    permission: "orders:read",
    list: listOrders,
    get: getOrder,
    update: async (db, actor, id, body) => {
      const patch = StatusPatch.parse(body)
      await runToolDirect(db, actor, "updateOrderStatus", { order: id, status: patch.status, reason: patch.reason ?? null }, { confirmed: patch.confirmed })
      return getOrder(db, id)
    },
  },
  inventory: { permission: "inventory:read", list: listInventory, get: getInventoryItem },
  tickets: {
    permission: "tickets:read",
    list: listTickets,
    get: getTicket,
    update: async (db, actor, id, body) => {
      const patch = StatusPatch.parse(body)
      await runToolDirect(db, actor, "updateTicketStatus", { ticket: id, status: patch.status }, { confirmed: patch.confirmed })
      return getTicket(db, id)
    },
  },
  tasks: {
    permission: "tasks:read",
    list: listTasks,
    get: getTask,
    update: async (db, actor, id, body) => {
      if (!actor.permissions.has("tasks:update")) throw new ApiError(403, "permission_denied", `Your role (${actor.role}) cannot update tasks.`)
      const { status } = z.object({ status: z.enum(t.TASK_STATUSES) }).parse(body)
      const before = await getTask(db, id)
      if (!before) throw new ApiError(404, "not_found", "No such task.")
      await db.update(t.tasks).set({ status, updatedAt: new Date() }).where(eq(t.tasks.id, id))
      await writeAudit(db, { actor, source: "ui", action: "record.updated", tool: "task.status", status: "success", permissionDecision: "allowed", params: { taskId: id, status }, previousState: { status: before.status }, newState: { status } })
      return getTask(db, id)
    },
  },
  reports: { permission: "reports:read", list: listReports, get: getReport },
  users: { permission: "users:read", list: listUsers, get: getUser, update: updateUser },
  workflows: {
    permission: "workflows:execute",
    list: async (db, query, actor) => {
      const scope = actor.permissions.has("workflows:read_all") ? null : actor.id
      await expireStaleApprovals(db, new Date(), { userId: scope })
      return listWorkflows(db, query, scope)
    },
    get: async (db, id, actor) => {
      await expireStaleApprovals(db, new Date(), { workflowId: id })
      const detail = await getWorkflowDetail(db, id)
      if (!detail) return null
      // Ownership: a workflow is visible to its owner, or to roles that may read every workflow.
      if (detail.userId !== actor.id && !actor.permissions.has("workflows:read_all")) throw new WorkflowError("not_found", "No such workflow.")
      return detail
    },
  },
  audit: { permission: "audit:read", list: listAudit, get: async () => null },
}
