import { NotFoundError, type DataAdapter } from "@/kit/data/adapter"
import type { ListQuery, ListResult } from "@/kit/data/list"
import { ApiRequestError, getJson, sendJson } from "@/lib/client/fetch"
import type { Serialized } from "@/lib/queries/common"
import type { CustomerRecord } from "@/lib/queries/customers"
import type { InventoryRecord } from "@/lib/queries/inventory"
import type { OrderRecord } from "@/lib/queries/orders"
import type { ReportRecord } from "@/lib/queries/reports"
import type { TaskRecord } from "@/lib/queries/tasks"
import type { TicketRecord } from "@/lib/queries/tickets"
import type { TransactionRecord } from "@/lib/queries/transactions"
import type { UserRecord } from "@/lib/queries/users"
import type { AuditRecord, WorkflowRecord } from "@/lib/queries/workflows"

/**
 * Every module screen reads and writes through this adapter, which calls the
 * app's own API (/api/data/<resource>). The server checks the session and the
 * role's permissions on every call; writes run through the tool registry.
 */
export type Resources = {
  transactions: Serialized<TransactionRecord>
  customers: Serialized<CustomerRecord>
  orders: Serialized<OrderRecord>
  inventory: Serialized<InventoryRecord>
  tickets: Serialized<TicketRecord>
  tasks: Serialized<TaskRecord>
  reports: Serialized<ReportRecord>
  users: Serialized<UserRecord>
  workflows: Serialized<WorkflowRecord>
  audit: Serialized<AuditRecord> & { id: string }
}

function rethrow(resource: string, id: string) {
  return (error: unknown): never => {
    if (error instanceof ApiRequestError && error.status === 404) throw new NotFoundError(resource, id)
    throw error
  }
}

export const adapter: DataAdapter<Resources> = {
  list(resource, query: ListQuery) {
    return getJson<ListResult<never>>(`/api/data/${resource}?query=${encodeURIComponent(JSON.stringify(query))}`)
  },
  get(resource, id) {
    return getJson<never>(`/api/data/${resource}/${encodeURIComponent(id)}`).catch(rethrow(resource, id))
  },
  update(resource, id, patch) {
    return sendJson<never>("PATCH", `/api/data/${resource}/${encodeURIComponent(id)}`, patch).catch(rethrow(resource, id))
  },
  create() {
    return Promise.reject(new Error("Records are created by workflows and module actions, not directly."))
  },
  remove() {
    return Promise.reject(new Error("Records are not deleted from the app; change their status instead."))
  },
  action(resource, name, payload) {
    return sendJson("POST", `/api/data/${resource}/actions/${encodeURIComponent(name)}`, payload)
  },
}
