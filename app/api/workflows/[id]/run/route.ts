import { handler } from "@/lib/api/http"
import { runWorkflow } from "@/lib/workflow/engine"
import type { WorkflowEvent } from "@/lib/workflow/events"

export const maxDuration = 60
export const dynamic = "force-dynamic"

/**
 * Runs (or resumes) a planned workflow and streams progress as server-sent
 * events. Closing the stream pauses the run; it can be resumed later.
 */
export const POST = handler<{ id: string }>("workflows:execute", async ({ request, actor, db, params }) => {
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
        await runWorkflow(db, actor, params.id, send, controller.signal)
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
