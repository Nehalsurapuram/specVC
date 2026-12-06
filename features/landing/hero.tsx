import { ArrowRightIcon, ShieldCheckIcon } from "lucide-react"
import Link from "next/link"

import { buttonVariants } from "@/components/ui/button"
import { cn } from "@/lib/utils"

import { IntentDemo } from "./intent-demo"
import { DotGrid } from "./section-heading"

/** Server component: only the demo inside the frame hydrates. */
export function Hero() {
  return (
    <section id="top" className="relative isolate overflow-hidden pt-20 pb-16 sm:pt-24 sm:pb-24">
      <DotGrid />

      <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto flex max-w-4xl animate-rise flex-col items-center text-center">
          <a
            href="#how-it-works"
            className="mb-8 inline-flex items-center gap-2 rounded-full border border-primary/30 bg-primary/5 px-4 py-1.5 text-sm font-medium text-primary transition-colors hover:bg-primary/10"
          >
            <ShieldCheckIcon className="size-3.5" aria-hidden />
            Typed tools, server-side permissions, a full audit trail
            <ArrowRightIcon className="size-3.5" aria-hidden />
          </a>

          <h1 className="text-4xl font-bold tracking-tight text-balance sm:text-6xl lg:text-7xl">
            Stop navigating. <span className="bg-linear-to-r from-primary to-primary/60 bg-clip-text text-transparent">Start accomplishing.</span>
          </h1>

          <p className="mx-auto mt-6 max-w-2xl text-lg text-pretty text-muted-foreground sm:text-xl">
            An intelligent web operating layer that transforms natural language objectives into secure, executable application workflows.
          </p>

          <div className="mt-10 flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
            <Link href="/overview" className={cn(buttonVariants({ size: "lg" }), "h-11 px-5 text-base")}>
              Launch app
              <ArrowRightIcon data-icon="inline-end" />
            </Link>
            <a href="#how-it-works" className={cn(buttonVariants({ variant: "outline", size: "lg" }), "h-11 bg-background px-5 text-base")}>
              See how it works
            </a>
          </div>
          <p className="mt-4 text-sm text-muted-foreground">Synthetic business data. Runs without an AI key using the built-in rule interpreter.</p>
        </div>

        <div className="relative mx-auto mt-16 max-w-6xl sm:mt-20">
          <div aria-hidden className="absolute -top-8 left-1/2 -z-10 h-40 w-[85%] -translate-x-1/2 rounded-full bg-primary/20 blur-3xl lg:h-72" />
          <div className="relative rounded-xl border border-primary/15 bg-card p-1.5 shadow-(--surface-shadow-raised) ring-4 ring-primary/5 sm:rounded-2xl sm:p-2">
            <IntentDemo />
          </div>
        </div>
      </div>
    </section>
  )
}
