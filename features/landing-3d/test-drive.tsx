"use client"

import Link from "next/link"
import { useEffect, useRef, useState } from "react"

import { postJson } from "@/lib/client/fetch"

import { DRIVE_SCENARIOS, type DriveScenario } from "./scenarios"

type StepStatus = "pending" | "validating" | "running" | "awaiting" | "retrying" | "done"
type Phase = "idle" | "interpreting" | "planned" | "executing" | "awaiting" | "done"

const STATUS_ICON: Record<StepStatus, string> = { pending: "○", validating: "◎", running: "↻", awaiting: "!", retrying: "↺", done: "✓" }
const STATUS_LABEL: Record<StepStatus, string> = {
  pending: "Pending",
  validating: "Checking permission",
  running: "Running",
  awaiting: "Awaiting approval",
  retrying: "Retrying",
  done: "Completed",
}

class Cancelled extends Error {}

/**
 * A local preview of the pipeline: interpret, plan, permission check, approval,
 * retry, verify. It plays timers only; "Run this for real" signs in as the
 * Manager demo account and opens the Intent Studio with the same objective
 * prefilled, where the server does the work against the synthetic data.
 */
export function TestDrive() {
  const [scenarioId, setScenarioId] = useState(DRIVE_SCENARIOS[0].id)
  const scenario = DRIVE_SCENARIOS.find((s) => s.id === scenarioId) ?? DRIVE_SCENARIOS[0]
  const [phase, setPhase] = useState<Phase>("idle")
  const [statuses, setStatuses] = useState<StepStatus[]>(() => scenario.steps.map(() => "pending"))
  const [notes, setNotes] = useState<(string | null)[]>(() => scenario.steps.map(() => null))
  const [message, setMessage] = useState("Pick an objective and press Run.")
  const abortRef = useRef<AbortController | null>(null)
  const [signingIn, setSigningIn] = useState(false)
  const [signInError, setSignInError] = useState<string | null>(null)
  const approveRef = useRef<(() => void) | null>(null)

  useEffect(() => () => abortRef.current?.abort(), [])

  const reset = (next: DriveScenario) => {
    abortRef.current?.abort()
    approveRef.current = null
    setPhase("idle")
    setStatuses(next.steps.map(() => "pending"))
    setNotes(next.steps.map(() => null))
    setMessage("Pick an objective and press Run.")
  }

  const choose = (id: string) => {
    const next = DRIVE_SCENARIOS.find((s) => s.id === id)
    if (!next) return
    setScenarioId(id)
    reset(next)
  }

  async function play(target: DriveScenario) {
    abortRef.current?.abort()
    const abort = new AbortController()
    abortRef.current = abort
    const sleep = (ms: number) =>
      new Promise<void>((resolve, reject) => {
        const timer = setTimeout(resolve, ms)
        abort.signal.addEventListener("abort", () => (clearTimeout(timer), reject(new Cancelled())), { once: true })
      })
    const waitForApproval = () =>
      new Promise<void>((resolve, reject) => {
        approveRef.current = resolve
        abort.signal.addEventListener("abort", () => reject(new Cancelled()), { once: true })
      })

    const current: StepStatus[] = target.steps.map(() => "pending")
    const currentNotes: (string | null)[] = target.steps.map(() => null)
    const update = (indexes: number[], status: StepStatus, note: (i: number) => string | null) => {
      for (const i of indexes) {
        current[i] = status
        currentNotes[i] = note(i)
      }
      setStatuses([...current])
      setNotes([...currentNotes])
    }

    try {
      setStatuses([...current])
      setNotes([...currentNotes])
      setPhase("interpreting")
      setMessage("Interpreting the objective into a schema-checked intent…")
      await sleep(900)
      setPhase("planned")
      setMessage(`Plan built from ${target.steps.length} registered tools. Risk: ${target.risk}.`)
      await sleep(800)

      const groups = [...new Set(target.steps.map((s) => s.group))].sort((a, b) => a - b)
      for (const group of groups) {
        const indexes = target.steps.flatMap((s, i) => (s.group === group ? [i] : []))
        setPhase("executing")
        update(indexes, "validating", () => "Role permission and input schema checked on the server")
        setMessage("Checking permissions before the step runs…")
        await sleep(600)

        const gated = indexes.filter((i) => target.steps[i].approval)
        if (gated.length > 0) {
          update(gated, "awaiting", (i) => target.steps[i].approval ?? null)
          setPhase("awaiting")
          setMessage("This step changes data. It waits for your explicit approval.")
          await waitForApproval()
          approveRef.current = null
          setPhase("executing")
        }

        update(indexes, "running", (i) => target.steps[i].detail)
        setMessage(`Running ${indexes.map((i) => target.steps[i].tool).join(" + ")}…`)
        await sleep(800)

        const flaky = indexes.filter((i) => target.steps[i].retry)
        if (flaky.length > 0) {
          update(flaky, "retrying", (i) => target.steps[i].retry ?? null)
          setMessage("A transient failure. The engine retries with backoff.")
          await sleep(1000)
          update(flaky, "running", () => "Attempt 2 of 3")
          await sleep(700)
        }

        update(indexes, "done", (i) => target.steps[i].done)
        await sleep(300)
      }
      setPhase("done")
      setMessage(`Preview complete. ${target.result}`)
    } catch (error) {
      if (!(error instanceof Cancelled)) throw error
    }
  }

  const busy = phase !== "idle" && phase !== "done"
  const studioHref = `/studio?prompt=${encodeURIComponent(scenario.prompt)}`
  const signInHref = `/sign-in?next=${encodeURIComponent(studioHref)}`

  /** Signs in with the one-click Manager demo account and opens the same intent, prefilled (not run), in the Studio. */
  async function runForReal() {
    abortRef.current?.abort()
    setSigningIn(true)
    setSignInError(null)
    try {
      await postJson("/api/auth/demo", { role: "manager" })
      // A full load, so the app starts with the new session cookie (the landing page is outside the app shell).
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign(studioHref)
    } catch {
      // Demo sign-in turned off (or unavailable): the normal sign-in page returns to the same intent.
      setSignInError("One-click demo sign-in is unavailable.")
      setSigningIn(false)
    }
  }

  return (
    <div className="id-demo" data-reveal>
      <div className="id-demo-head">
        <span>
          <i /> INTENT STUDIO / PREVIEW
        </span>
        <span>SIMULATED LOCALLY · NOTHING IS SENT</span>
      </div>
      <div className="id-demo-body">
        <div className="id-controls">
          <span className="id-field-label" id="id-objective-label">
            YOUR INTENT
          </span>
          <div className="id-choices" role="radiogroup" aria-labelledby="id-objective-label">
            {DRIVE_SCENARIOS.map((s) => (
              <button
                key={s.id}
                type="button"
                role="radio"
                aria-checked={s.id === scenario.id}
                className="id-choice"
                disabled={busy}
                onClick={() => choose(s.id)}
              >
                {s.prompt}
              </button>
            ))}
          </div>

          <dl className="id-intent">
            <div>
              <dt>MODULE</dt>
              <dd>{scenario.module}</dd>
            </div>
            <div>
              <dt>FILTERS</dt>
              <dd>{scenario.filters.join(", ")}</dd>
            </div>
            <div>
              <dt>RISK</dt>
              <dd data-risk={scenario.risk}>{scenario.risk}</dd>
            </div>
          </dl>

          <button type="button" className="id-run" disabled={busy} onClick={() => void play(scenario)}>
            {phase === "done" ? "RUN THE PREVIEW AGAIN" : "RUN THE PREVIEW"} <b aria-hidden>↗</b>
          </button>
          {phase === "awaiting" && (
            <button type="button" className="id-confirm" onClick={() => approveRef.current?.()}>
              APPROVE THIS STEP <b aria-hidden>✓</b>
            </button>
          )}
          <p className="id-status" aria-live="polite">
            {message}
          </p>
          <p className="id-status">Preview: simulated locally. Sign in to run it against live (synthetic) data.</p>
          <button type="button" className="id-real" disabled={busy || signingIn} onClick={() => void runForReal()}>
            {signingIn ? "SIGNING IN AS MANAGER…" : "RUN THIS FOR REAL"} <b aria-hidden>→</b>
          </button>
          {signInError && (
            <p className="id-status" role="alert">
              {signInError} <Link href={signInHref}>Sign in</Link>
            </p>
          )}
        </div>

        <ol className="id-route" aria-label="Workflow plan">
          {scenario.steps.map((step, i) => (
            <li key={`${scenario.id}-${i}`} className="id-node" data-status={statuses[i]}>
              <span className="id-node-index">{String(i + 1).padStart(2, "0")}</span>
              <span className="id-node-body">
                <strong>{step.tool}</strong>
                <small>{notes[i] ?? (step.approval ? "Requires approval" : step.detail)}</small>
              </span>
              <b className="id-node-state" aria-label={STATUS_LABEL[statuses[i]]} title={STATUS_LABEL[statuses[i]]}>
                {STATUS_ICON[statuses[i]]}
              </b>
            </li>
          ))}
        </ol>
      </div>
    </div>
  )
}
