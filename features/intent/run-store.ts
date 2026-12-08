"use client"

import { create } from "zustand"

import { AppActionSchema, type AppAction } from "@/lib/app-actions/schema"
import { ApiRequestError, getJson, postJson } from "@/lib/client/fetch"
import type { StepStatus, WorkflowStatus } from "@/lib/db/schema"
import type { SerializedError } from "@/lib/workflow/errors"
import type { RunCheck, StepVerification, WorkflowEvent } from "@/lib/workflow/events"

import type { WorkflowView } from "./types"

/**
 * The active workflow run, shared by the Intent Studio and the run dock.
 * It lives outside React pages, so a run keeps streaming while a workflow
 * navigates the user to another screen.
 */

export interface LiveStep {
  status: StepStatus
  attempt: number
  maxAttempts: number
  summary?: string
  error?: SerializedError
  verification?: StepVerification | null
  nextRetryMs?: number
  durationMs?: number | null
}

export interface PendingConfirmation {
  confirmationId: string
  stepKey: string
  riskLevel: string
  summary: string
  details: unknown
  expiresAt: string
}

type Phase = "idle" | "interpreting" | "streaming" | "settled"

/** Demonstration modes: one transient failure (retried), or a postcondition that fails (rolled back). */
export type SimulateMode = false | "transient" | "verification"

interface RunState {
  phase: Phase
  workflow: WorkflowView | null
  status: WorkflowStatus | null
  live: Record<string, LiveStep>
  feed: { at: number; level: "info" | "warn" | "error"; message: string; stepKey?: string }[]
  confirmation: PendingConfirmation | null
  message: string | null
  error: string | null
  /** The last command sent, so a failed request can be retried as it was. */
  lastRequest: { command: string; simulateFailure: SimulateMode; contextWorkflowId?: string | null } | null
  /** Run-level checks from the verifying phase. */
  checks: RunCheck[] | null
  applied: AppAction[]
  autoApply: boolean
  dispatcher: ((action: AppAction) => void) | null
  busy: boolean
  dockOpen: boolean
  setDispatcher: (dispatcher: ((action: AppAction) => void) | null) => void
  setAutoApply: (value: boolean) => void
  setDockOpen: (value: boolean) => void
  start: (command: string, options: { simulateFailure: SimulateMode | boolean; contextWorkflowId?: string | null }) => Promise<void>
  answer: (answer: { value?: string; text?: string }) => Promise<void>
  load: (id: string) => Promise<void>
  run: (id: string) => Promise<void>
  decide: (decision: "approved" | "rejected") => Promise<void>
  cancel: () => Promise<void>
  retry: () => Promise<void>
  rollback: () => Promise<void>
  applyAction: (action: AppAction) => void
  reset: () => void
}

let controller: AbortController | null = null
/** Bumped by reset(): a load that started before a reset must not bring the cleared run back. */
let generation = 0

/** How long the browser waits for interpretation and planning before showing a retry. */
const INTERPRET_TIMEOUT_MS = 55_000

function message(error: unknown): string {
  if (error instanceof DOMException && (error.name === "TimeoutError" || error.name === "AbortError")) return `No answer from the server after ${INTERPRET_TIMEOUT_MS / 1000} seconds. Nothing was run.`
  return error instanceof ApiRequestError || error instanceof Error ? error.message : "Something went wrong."
}

async function* readEvents(response: Response): AsyncGenerator<WorkflowEvent | { type: "error"; message: string; code: string }> {
  const reader = response.body!.pipeThrough(new TextDecoderStream()).getReader()
  let buffer = ""
  while (true) {
    const { value, done } = await reader.read()
    if (done) break
    buffer += value
    let boundary = buffer.indexOf("\n\n")
    while (boundary >= 0) {
      const chunk = buffer.slice(0, boundary)
      buffer = buffer.slice(boundary + 2)
      const data = chunk
        .split("\n")
        .filter((line) => line.startsWith("data:"))
        .map((line) => line.slice(5).trimStart())
        .join("\n")
      if (data) {
        try {
          yield JSON.parse(data)
        } catch {
          // ignore a malformed frame
        }
      }
      boundary = buffer.indexOf("\n\n")
    }
  }
}

export const useRunStore = create<RunState>((set, get) => ({
  phase: "idle",
  workflow: null,
  status: null,
  live: {},
  feed: [],
  confirmation: null,
  message: null,
  error: null,
  lastRequest: null,
  checks: null,
  applied: [],
  autoApply: true,
  dispatcher: null,
  busy: false,
  dockOpen: true,

  setDispatcher: (dispatcher) => set({ dispatcher }),
  setAutoApply: (autoApply) => set({ autoApply }),
  setDockOpen: (dockOpen) => set({ dockOpen }),

  reset: () => {
    generation++
    controller?.abort()
    controller = null
    set({ phase: "idle", workflow: null, status: null, live: {}, feed: [], confirmation: null, message: null, error: null, lastRequest: null, applied: [], busy: false, checks: null })
  },

  applyAction: (action) => {
    const parsed = AppActionSchema.safeParse(action)
    if (!parsed.success) return
    get().dispatcher?.(parsed.data)
    set((state) => ({ applied: [...state.applied, parsed.data] }))
  },

  async start(command, options) {
    get().reset()
    const simulateFailure: SimulateMode = options.simulateFailure === true ? "transient" : options.simulateFailure
    set({ phase: "interpreting", dockOpen: true, lastRequest: { command, simulateFailure, contextWorkflowId: options.contextWorkflowId } })
    try {
      const response = await postJson<{ workflow: WorkflowView; message: string | null }>("/api/workflows", {
        command,
        simulateFailure,
        ...(options.contextWorkflowId ? { contextWorkflowId: options.contextWorkflowId } : {}),
      }, { signal: AbortSignal.timeout(INTERPRET_TIMEOUT_MS) })
      set({ workflow: response.workflow, status: response.workflow.status, message: response.message, phase: "settled" })
      // Put the run in the address, so a refresh reopens it from the stored history.
      if (window.location.pathname === "/studio") window.history.replaceState(null, "", `/studio?run=${response.workflow.id}`)
      if (response.workflow.status === "planned") await get().run(response.workflow.id)
    } catch (error) {
      set({ phase: "idle", error: message(error) })
    }
  },

  async answer(answer) {
    const { workflow } = get()
    if (!workflow) return
    set({ busy: true, error: null, phase: "interpreting" })
    try {
      const response = await postJson<{ workflow: WorkflowView; message: string | null }>(`/api/workflows/${workflow.id}/clarify`, answer)
      set({ workflow: response.workflow, status: response.workflow.status, message: response.message, phase: "settled", live: {}, feed: [], checks: null })
      if (response.workflow.status === "planned") await get().run(response.workflow.id)
    } catch (error) {
      set({ phase: "settled", error: message(error) })
    } finally {
      set({ busy: false })
    }
  },

  async load(id) {
    const started = generation
    try {
      const { workflow } = await getJson<{ workflow: WorkflowView }>(`/api/workflows/${id}`)
      if (started !== generation) return
      const pending = workflow.confirmations.find((entry) => entry.status === "pending")
      const step = pending ? workflow.steps.find((entry) => entry.id === pending.stepId) : undefined
      const streaming = get().phase === "streaming"
      set({
        workflow,
        status: workflow.status,
        phase: streaming ? "streaming" : "settled",
        // Outside a stream the stored steps are the truth: live updates from an earlier stream
        // (a step still "awaiting approval" after a rejection) must not override them.
        ...(streaming ? {} : { live: {} }),
        message: messageFor(workflow, get().message),
        checks: workflow.result?.checks ?? get().checks,
        confirmation:
          pending && step && workflow.status === "awaiting_approval"
            ? { confirmationId: pending.id, stepKey: step.stepKey, riskLevel: pending.riskLevel, summary: pending.summary, details: (pending.details as { preview?: unknown } | null)?.preview ?? null, expiresAt: pending.expiresAt }
            : null,
      })
    } catch (error) {
      if (started === generation) set({ error: message(error) })
    }
  },

  async run(id) {
    controller?.abort()
    const abort = new AbortController()
    controller = abort
    set({ phase: "streaming", error: null, confirmation: null })
    try {
      const response = await fetch(`/api/workflows/${id}/run${get().autoApply ? "" : "?apply=0"}`, { method: "POST", signal: abort.signal, headers: { accept: "text/event-stream" } })
      if (!response.ok || !response.body) {
        const body = (await response.json().catch(() => null)) as { error?: { message?: string } } | null
        throw new Error(body?.error?.message ?? `The run could not start (${response.status}).`)
      }
      for await (const event of readEvents(response)) {
        if (abort.signal.aborted) break
        switch (event.type) {
          case "workflow":
            set({ status: event.status })
            break
          case "step":
            set((state) => ({
              live: {
                ...state.live,
                [event.stepKey]: { status: event.status, attempt: event.attempt, maxAttempts: event.maxAttempts, summary: event.summary ?? state.live[event.stepKey]?.summary, error: event.error, verification: event.verification, nextRetryMs: event.nextRetryMs, durationMs: event.durationMs },
              },
            }))
            break
          case "log":
            set((state) => ({ feed: [...state.feed.slice(-199), { at: Date.now(), level: event.level, message: event.message, stepKey: event.stepKey }] }))
            break
          case "action":
            // Refreshing cached data is not navigation: it always happens, so a new report or a
            // changed order shows up even when "Update the app as the workflow runs" is off.
            if (get().autoApply || event.action.type === "refresh") get().applyAction(event.action)
            break
          case "confirmation":
            set({ confirmation: { confirmationId: event.confirmationId, stepKey: event.stepKey, riskLevel: event.riskLevel, summary: event.summary, details: event.details, expiresAt: event.expiresAt }, dockOpen: true })
            break
          case "checks":
            set({ checks: event.checks })
            break
          case "done":
            set({ status: event.status, message: event.summary })
            break
          case "error":
            set({ error: event.message })
            break
        }
      }
    } catch (error) {
      if (!abort.signal.aborted) set({ error: message(error) })
    } finally {
      if (controller === abort) {
        controller = null
        set({ phase: "settled" })
        await get().load(id)
      }
    }
  },

  async decide(decision) {
    const { workflow, confirmation } = get()
    if (!workflow || !confirmation) return
    set({ busy: true, error: null })
    try {
      const result = await postJson<{ status: WorkflowStatus }>(`/api/workflows/${workflow.id}/confirmations/${confirmation.confirmationId}`, { decision })
      // The decision is final on the server: drop the step's live "awaiting approval" state at once.
      set((state) => ({ confirmation: null, status: result.status, live: withoutStep(state.live, confirmation.stepKey) }))
      if (result.status === "planned") await get().run(workflow.id)
      else await get().load(workflow.id)
    } catch (error) {
      set({ error: message(error) })
      await get().load(workflow.id)
    } finally {
      set({ busy: false })
    }
  },

  async cancel() {
    const { workflow } = get()
    if (!workflow) return
    set({ busy: true })
    try {
      await postJson(`/api/workflows/${workflow.id}/cancel`)
      if (get().phase !== "streaming") await get().load(workflow.id)
    } catch (error) {
      set({ error: message(error) })
    } finally {
      set({ busy: false })
    }
  },

  async retry() {
    const { workflow } = get()
    if (!workflow) return
    set({ busy: true, error: null, live: {} })
    try {
      await postJson(`/api/workflows/${workflow.id}/retry`)
      await get().run(workflow.id)
    } catch (error) {
      set({ error: message(error) })
    } finally {
      set({ busy: false })
    }
  },

  async rollback() {
    const { workflow } = get()
    if (!workflow) return
    set({ busy: true, error: null })
    try {
      const result = await postJson<{ notes: string[] }>(`/api/workflows/${workflow.id}/rollback`)
      set({ message: `Rolled back: ${result.notes.join(" ")}` })
      get().dispatcher?.({ type: "refresh", resources: ["tasks", "inventory", "orders", "tickets", "reports", "metrics"] })
      await get().load(workflow.id)
    } catch (error) {
      set({ error: message(error) })
    } finally {
      set({ busy: false })
    }
  },
}))

function withoutStep(live: Record<string, LiveStep>, stepKey: string): Record<string, LiveStep> {
  return Object.fromEntries(Object.entries(live).filter(([key]) => key !== stepKey))
}

/** The outcome line for a loaded workflow: the stored error or result of a finished run, otherwise what is on screen. */
export function messageFor(workflow: Pick<WorkflowView, "status" | "error" | "result">, current: string | null): string | null {
  switch (workflow.status) {
    case "denied":
    case "needs_clarification":
      return workflow.error?.message ?? null
    case "completed":
    case "cancelled":
    case "failed":
    case "rolled_back":
      return workflow.result?.summary ?? workflow.error?.message ?? current
    default:
      return current
  }
}

/**
 * Progress of a run: steps that actually completed, over all steps. A skipped
 * step counts only when the run completed (nothing was left to do, e.g. no
 * records matched); after a rejection, failure or rollback it is not progress.
 */
export function runProgress(stepStatuses: readonly StepStatus[], workflowStatus: WorkflowStatus | null) {
  const total = stepStatuses.length
  const done = stepStatuses.filter((status) => status === "completed" || (status === "skipped" && workflowStatus === "completed")).length
  return { done, total, percent: total ? Math.round((done / total) * 100) : 0 }
}

/** Merges the stored step with live stream updates. */
export function stepState(workflow: WorkflowView | null, live: Record<string, LiveStep>, stepKey: string) {
  const stored = workflow?.steps.find((step) => step.stepKey === stepKey)
  const update = live[stepKey]
  return {
    status: (update?.status ?? stored?.status ?? "pending") as StepStatus,
    attempt: update?.attempt ?? stored?.attempts ?? 0,
    maxAttempts: update?.maxAttempts ?? stored?.maxAttempts ?? 1,
    summary: update?.summary ?? stored?.output?._summary,
    error: update?.error ?? stored?.error ?? undefined,
    verification: update?.verification ?? stored?.verification ?? null,
    nextRetryMs: update?.nextRetryMs,
    durationMs: update?.durationMs ?? stored?.durationMs ?? null,
  }
}
