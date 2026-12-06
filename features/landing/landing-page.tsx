import { Capabilities } from "./capabilities"
import { Cta } from "./cta"
import { Faq } from "./faq"
import { Footer } from "./footer"
import { Hero } from "./hero"
import { HowItWorks } from "./how-it-works"
import { LandingNavbar } from "./navbar"
import { Security } from "./security"
import { Technology } from "./technology"
import { WorkflowVisualization } from "./workflow-visualization"

/**
 * The WebIntentOS marketing page. A server component: only the navbar, the hero's
 * intent simulation (intent-demo.tsx) and the FAQ accordion hydrate.
 * Bands alternate plain and bg-muted/50.
 */
export function LandingPage() {
  return (
    <div className="min-h-svh bg-background text-foreground">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:inset-s-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:text-sm focus:shadow-(--surface-shadow-raised)"
      >
        Skip to content
      </a>
      <LandingNavbar />
      <main id="main">
        <Hero />
        <HowItWorks />
        <Capabilities />
        <WorkflowVisualization />
        <Security />
        <Technology />
        <Faq />
        <Cta />
      </main>
      <Footer />
    </div>
  )
}
