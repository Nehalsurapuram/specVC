import { sendJson } from "@/lib/client/fetch"

/** A server type as JSON delivers it: every Date, however deeply nested, becomes an ISO string. */
export type Json<T> = T extends Date ? string : T extends readonly (infer U)[] ? Json<U>[] : T extends object ? { [K in keyof T]: Json<T[K]> } : T

/**
 * PATCH /api/data/<resource>/<id> with fields the kit adapter's typed `update`
 * does not know about (`confirmed`, `reason`). Errors carry the server's message.
 */
export function patchRecord<T>(resource: string, id: string, body: Record<string, unknown>): Promise<T> {
  return sendJson<T>("PATCH", `/api/data/${resource}/${encodeURIComponent(id)}`, body)
}

/** The result shape of POST /api/data/<resource>/actions/<name>. */
export interface ActionResult<Output> {
  output: Output
  summary: string
  verification?: unknown
}
