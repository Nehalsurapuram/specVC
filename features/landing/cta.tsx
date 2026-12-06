import { ArrowRightIcon } from "lucide-react"
import Link from "next/link"

import { buttonVariants } from "@/components/ui/button"
import { cn } from "@/lib/utils"

import { DotGrid } from "./section-heading"

export function Cta() {
  return (
    <section id="launch" aria-labelledby="cta-title" className="relative isolate scroll-mt-16 overflow-hidden bg-muted/50 py-24 sm:py-32">
      <DotGrid className="[mask-image:radial-gradient(ellipse_50%_60%_at_50%_50%,black,transparent)]" />
      <div className="mx-auto flex max-w-4xl flex-col items-center px-4 text-center sm:px-6 lg:px-8">
        <h2 id="cta-title" className="text-4xl font-bold tracking-tight text-balance sm:text-5xl lg:text-6xl">
          Tell it the outcome. <span className="bg-linear-to-r from-primary to-primary/60 bg-clip-text text-transparent">Watch it get done.</span>
        </h2>
        <p className="mt-6 max-w-2xl text-lg text-pretty text-muted-foreground">
          Sign in as an Admin, Manager or Viewer and try the same objectives on synthetic business data, with every step checked and recorded.
        </p>
        <div className="mt-10 flex w-full flex-col justify-center gap-3 sm:w-auto sm:flex-row">
          <Link href="/overview" className={cn(buttonVariants({ size: "lg" }), "h-11 px-5 text-base")}>
            Launch app
            <ArrowRightIcon data-icon="inline-end" />
          </Link>
          <a href="#how-it-works" className={cn(buttonVariants({ variant: "outline", size: "lg" }), "h-11 bg-background px-5 text-base")}>
            See how it works
          </a>
        </div>
      </div>
    </section>
  )
}
