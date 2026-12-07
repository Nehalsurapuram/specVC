import Link from "next/link"

import { WebIntentGlyph } from "@/components/chronicle/logo"
import { RoverStage } from "@/features/landing-3d/rover-stage"

import "./sign-in.css"

/**
 * The sign-in frame, matching the 3D landing page: the yellow rover hero on the
 * left (on top on small screens), the cream sign-in panel beside it. Styling
 * only: authentication lives in SignInForm and /api/auth.
 */
export function AuthShell({ children, note }: { children: React.ReactNode; note?: React.ReactNode }) {
  return (
    <div className="wi-auth">
      <section className="wi-hero" aria-label="WebIntentOS introduction">
        <header className="wi-brand">
          <Link href="/" aria-label="WebIntentOS home">
            <WebIntentGlyph className="wi-logo" />
            WebIntentOS
          </Link>
          <Link className="wi-back" href="/">
            ← BACK HOME
          </Link>
        </header>
        <div className="wi-hero-word" aria-hidden>
          <p>THE WEB, IN MOTION.</p>
          <strong>LET’S GO!</strong>
        </div>
        <RoverStage className="wi-stage" canvasClassName="wi-rover" fallbackClassName="wi-rover-fallback" />
        <div className="wi-hero-bottom">
          <h2>
            Stop navigating.
            <br />
            Start accomplishing.
          </h2>
          <p>Describe the outcome. Every action is permission-checked on the server, and sensitive changes wait for your approval.</p>
          <div className="wi-meta">
            <span>01 / THE STARTING LINE</span>
            <span>↔ DRAG TO EXPLORE</span>
          </div>
        </div>
      </section>

      <main className="wi-auth-panel">
        <div className="wi-auth-top">
          <span>02 / ACCESS YOUR WORKSPACE</span>
          <span>
            <i /> READY TO GO
          </span>
        </div>
        <div className="wi-auth-inner">
          {children}
          <p className="wi-auth-note">{note ?? "All business data in this workspace is synthetic. No real payments are made."}</p>
        </div>
        <footer className="wi-auth-footer">
          <span>WEBINTENTOS ©</span>
          <span>INTENT → ACTION</span>
        </footer>
      </main>
    </div>
  )
}

export function AuthHeader({ title, description }: { title: React.ReactNode; description: React.ReactNode }) {
  return (
    <>
      <h1 className="wi-auth-title">{title}</h1>
      <p className="wi-auth-intro">{description}</p>
    </>
  )
}
