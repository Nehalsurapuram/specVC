import { and, eq } from "drizzle-orm"

import { ApiError, handler } from "@/lib/api/http"
import * as t from "@/lib/db/schema"
import { runWorkflow } from "@/lib/workflow/engine"
import type { WorkflowEvent } from "@/lib/workflow/events"

export const maxDuration = 60
export const dynamic = "force-dynamic"

/**
 * Runs (or resumes) a planned workflow and streams progress as server-sent
 * events. Closing the stream pauses the run; it can be resumed later.
 */
export const POST = handler<{ id: string }>("workflows:execute", async ({ request, actor, db, params }) => {
  // Refuse before opening the stream, so the HTTP status says so (the engine checks again when it claims the run).
  const [workflow] = await db
    .select({ status: t.workflows.status, error: t.workflows.error })
    .from(t.workflows)
    .where(and(eq(t.workflows.id, params.id), eq(t.workflows.userId, actor.id)))
    .limit(1)
  if (!workflow) throw new ApiError(404, "not_found", "Workflow not found.")
  // A denied plan stays denied: the permission check already ran on the server and is enforced here too.
  if (workflow.status === "denied") throw new ApiError(403, "forbidden", (workflow.error as { message?: string } | null)?.message ?? "Denied: your role cannot run this workflow.")
  if (workflow.status !== "planned" && workflow.status !== "running" && workflow.status !== "verifying") throw new ApiError(409, "conflict", `A ${workflow.status.replaceAll("_", " ")} workflow cannot be run.`)

  // ?apply=0: the Studio will not navigate or apply filters, so UI steps report that instead of "Opened …".
  const applyActions = new URL(request.url).searchParams.get("apply") !== "0"
  const encoder = new TextEncoder()
  const controller = new AbortController()
  request.signal.addEventListener("abort", () => controller.abort(), { once: true })

  const stream = new ReadableStream<Uint8Array>({
    async start(sink) {
      let open = true
      const send = (event: WorkflowEvent | { type: "error"; message: string; code: string }) => {
        if (!open) return
        try {
          sink.enqueue(encoder.encode(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`))
        } catch {
          open = false
        }
      }
      const heartbeat = setInterval(() => {
        if (!open) return
        try {
          sink.enqueue(encoder.encode(": keep-alive\n\n"))
        } catch {
          open = false
        }
      }, 10_000)
      try {
        await runWorkflow(db, actor, params.id, send, controller.signal, { applyActions })
      } catch (error) {
        const kind = (error as { kind?: string }).kind ?? "internal"
        send({ type: "error", code: kind, message: kind === "internal" ? "The workflow could not be started." : (error as Error).message })
      } finally {
        clearInterval(heartbeat)
        open = false
        try {
          sink.close()
        } catch {
          // already closed by the client
        }
      }
    },
    cancel() {
      controller.abort()
    },
  })

  return new Response(stream, {
    headers: { "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "no-cache, no-transform", Connection: "keep-alive", "X-Accel-Buffering": "no" },
  })
})
