"use client"

import Link from "next/link"
import { type RefObject, useEffect, useRef, useState } from "react"

import { BrandCredit } from "@/components/chronicle/brand-logo"

import { mountRover } from "./rover"
import { TestDrive } from "./test-drive"
import "./landing-3d.css"

const STEPS = [
  { title: "Intent", text: "Say what you want done. The command is screened, then read into a schema-checked intent." },
  { title: "Plan", text: "Only registered tools, validated inputs. No model-written SQL or code, ever." },
  { title: "Authorize", text: "Every step is permission-checked on the server, before it runs and again as it runs." },
  { title: "Execute", text: "Sensitive steps wait for your approval. Failures retry, roll back, and everything is audited." },
]

const GUARDRAILS = [
  { mark: "01", title: "No raw SQL", text: "The model returns a Zod-validated interpretation. Tools run parameterized queries." },
  { mark: "02", title: "Server-side permissions", text: "Roles load from the database on every request. The UI hiding a button is convenience, not security." },
  { mark: "03", title: "Explicit approval", text: "Cancelling orders, closing tickets and purchasing tasks stop for a yes bound to the exact input." },
  { mark: "04", title: "Injection screening", text: "Commands and records are untrusted data. Flagged commands are refused and audited." },
  { mark: "05", title: "Append-only audit", text: "Every run, step, decision and denial is written to a log the database will not let anyone edit." },
  { mark: "06", title: "Synthetic data", text: "All business records are generated. No real payments are ever executed." },
]

const TICKER = ["THINK LESS", "DO MORE", "INTENT → ACTION", "APPROVE WHAT MATTERS", "AUDIT EVERYTHING"]

/** Adds .is-in to [data-reveal] elements as they scroll into view, and a 3D tilt to [data-tilt] cards. */
function useScrollEffects(root: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const element = root.current
    if (!element) return
    element.classList.add("id-js")
    const reveal = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-in")
            reveal.unobserve(entry.target)
          }
        }
      },
      { rootMargin: "0px 0px -8% 0px", threshold: 0.12 }
    )
    element.querySelectorAll("[data-reveal]").forEach((node) => reveal.observe(node))

    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches
    const finePointer = matchMedia("(pointer: fine)").matches
    const cards = reduce || !finePointer ? [] : [...element.querySelectorAll<HTMLElement>("[data-tilt]")]
    const onMove = (event: PointerEvent) => {
      const card = event.currentTarget as HTMLElement
      const rect = card.getBoundingClientRect()
      const x = (event.clientX - rect.left) / rect.width - 0.5
      const y = (event.clientY - rect.top) / rect.height - 0.5
      card.style.setProperty("--rx", `${(-y * 10).toFixed(2)}deg`)
      card.style.setProperty("--ry", `${(x * 12).toFixed(2)}deg`)
      card.style.setProperty("--gx", `${((x + 0.5) * 100).toFixed(1)}%`)
      card.style.setProperty("--gy", `${((y + 0.5) * 100).toFixed(1)}%`)
    }
    const onLeave = (event: PointerEvent) => {
      const card = event.currentTarget as HTMLElement
      card.style.setProperty("--rx", "0deg")
      card.style.setProperty("--ry", "0deg")
    }
    for (const card of cards) {
      card.addEventListener("pointermove", onMove)
      card.addEventListener("pointerleave", onLeave)
    }
    return () => {
      reveal.disconnect()
      for (const card of cards) {
        card.removeEventListener("pointermove", onMove)
        card.removeEventListener("pointerleave", onLeave)
      }
    }
  }, [root])
}

function RoverStage() {
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    try {
      return mountRover(canvas)
    } catch (error) {
      console.warn("3D rover unavailable:", error)
      // The canvas cannot render; show the static badge instead.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setFailed(true)
    }
  }, [])

  return (
    <div className="id-stage">
      {failed ? (
        <div className="id-fallback" aria-hidden>
          W<span>!</span>
        </div>
      ) : (
        <canvas
          ref={canvasRef}
          className="id-canvas"
          tabIndex={0}
          role="img"
          aria-label="Interactive yellow 3D rover. Drag or use the arrow keys to turn it."
        />
      )}
    </div>
  )
}

export function Landing3D() {
  const rootRef = useRef<HTMLDivElement>(null)
  useScrollEffects(rootRef)
  const ticker = [...TICKER, ...TICKER]

  return (
    <div ref={rootRef} className="intent3d" id="top">
      <a className="id-skip" href="#how">
        Skip to content
      </a>

      <section className="id-hero" aria-label="WebIntentOS introduction">
        <header className="id-nav">
          <a className="id-logo" href="#top" aria-label="WebIntentOS home">
            W<span>!</span>
          </a>
          <nav aria-label="Main navigation">
            <a href="#how">THE ENGINE</a>
            <a href="#drive">TEST DRIVE</a>
            <a href="#guardrails">GUARDRAILS</a>
          </nav>
          <div className="id-nav-actions">
            <Link className="id-nav-link" href="/sign-in">
              SIGN IN
            </Link>
            <Link className="id-nav-cta" href="/overview">
              LAUNCH <span aria-hidden>↗</span>
            </Link>
          </div>
        </header>

        <div className="id-hero-copy">
          <span className="id-eyebrow">
            <i /> INTENT-BASED WEB NAVIGATION
          </span>
          <h1 aria-label="Go do!">
            <span aria-hidden>G</span>
            <span aria-hidden>O</span>
            <span className="id-space" aria-hidden>
              {" "}
            </span>
            <span aria-hidden>D</span>
            <span aria-hidden>O</span>
            <span aria-hidden>!</span>
          </h1>
        </div>

        <RoverStage />

        <div className="id-hero-bottom">
          <div>
            <span className="id-small">01 / WEBINTENTOS</span>
            <p>Stop navigating. Start accomplishing.</p>
          </div>
          <div className="id-drag" aria-hidden>
            <span>↔</span> DRAG TO EXPLORE
          </div>
          <a className="id-scroll" href="#how">
            SCROLL TO START <b aria-hidden>↓</b>
          </a>
        </div>
      </section>

      <div className="id-ticker" aria-hidden>
        <div>
          {ticker.map((word, i) => (
            <span key={i}>
              {word} <b>✳</b>{" "}
            </span>
          ))}
        </div>
      </div>

      <main>
        <section className="id-engine" id="how" aria-labelledby="id-engine-title">
          <div className="id-section-top">
            <span>02 / UNDER THE HOOD</span>
            <span>BUILT FOR ACTION ↘</span>
          </div>
          <div className="id-engine-grid">
            <div data-reveal>
              <p className="id-label">NOT A CHATBOT OVERLAY.</p>
              <h2 id="id-engine-title">
                Less talk.
                <br />
                More <em>GO.</em>
              </h2>
              <p className="id-description">
                WebIntentOS turns a plain-language objective into a validated, permission-checked workflow. It runs against real records, asks before sensitive changes, verifies each result and
                then updates the app for you: the right page, the right filters, the right records selected.
              </p>
              <a className="id-pill" href="#drive">
                TAKE A TEST DRIVE <b aria-hidden>↗</b>
              </a>
            </div>
            <ol className="id-steps">
              {STEPS.map((step, i) => (
                <li key={step.title} data-reveal style={{ transitionDelay: `${i * 90}ms` }}>
                  <span>{String(i + 1).padStart(2, "0")}</span>
                  <strong>{step.title}</strong>
                  <p>{step.text}</p>
                  <b aria-hidden>{i === STEPS.length - 1 ? "✓" : "↘"}</b>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="drive" className="id-drive" aria-labelledby="id-drive-title">
          <div className="id-section-top">
            <span>03 / TEST DRIVE</span>
            <span>THE REAL PLANS, PLAYED LOCALLY</span>
          </div>
          <h2 id="id-drive-title" data-reveal>
            START YOUR
            <br />
            <em>ENGINE.</em>
          </h2>
          <p className="id-description" data-reveal>
            Pick an objective and watch the plan the server would build: the registered tools, the permission checks, the approval gate and the retry. Then run it for real in the Intent Studio.
          </p>
          <TestDrive />
        </section>

        <section id="guardrails" className="id-guard" aria-labelledby="id-guard-title">
          <div className="id-section-top">
            <span>04 / GUARDRAILS</span>
            <span>SAFE BY CONSTRUCTION</span>
          </div>
          <h2 id="id-guard-title" data-reveal>
            FAST.
            <br />
            NEVER <em>RECKLESS.</em>
          </h2>
          <ul className="id-guard-grid">
            {GUARDRAILS.map((item, i) => (
              <li key={item.title} className="id-card" data-tilt data-reveal style={{ transitionDelay: `${(i % 3) * 80}ms` }}>
                <span className="id-card-mark">{item.mark}</span>
                <strong>{item.title}</strong>
                <p>{item.text}</p>
              </li>
            ))}
          </ul>
          <div className="id-roles" data-reveal>
            <div>
              <strong>ADMIN</strong>
              <span>Everything, including users, roles and the full audit trail.</span>
            </div>
            <div>
              <strong>MANAGER</strong>
              <span>Reads all modules, updates orders and tickets, creates restock tasks, exports.</span>
            </div>
            <div>
              <strong>VIEWER</strong>
              <span>Reads data and runs read-only workflows. Changes are refused on the server.</span>
            </div>
          </div>
        </section>
      </main>

      <footer className="id-footer">
        <div data-reveal>
          <span className="id-small">05 / YOUR TURN</span>
          <h2>
            READY.
            <br />
            SET. <em>GO!</em>
          </h2>
        </div>
        <Link href="/overview" className="id-footer-cta" data-reveal>
          LAUNCH
          <br />
          WEBINTENTOS <span aria-hidden>↗</span>
        </Link>
        <div className="id-footline">
          <strong>WEBINTENTOS</strong>
          <span>All business data is synthetic. One-click Admin, Manager and Viewer sign-in.</span>
          <BrandCredit className="id-credit" />
          <a href="#top">BACK TO TOP ↑</a>
        </div>
      </footer>
    </div>
  )
}
