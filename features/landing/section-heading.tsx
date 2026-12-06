import { cn } from "@/lib/utils"

/** The small pill, heading and lede every landing section opens with. */
export function SectionHeading({
  eyebrow,
  title,
  lede,
  align = "center",
  id,
  className,
}: {
  eyebrow: string
  title: string
  lede?: string
  align?: "center" | "start"
  id?: string
  className?: string
}) {
  return (
    <div className={cn("flex max-w-3xl flex-col gap-5", align === "center" && "mx-auto items-center text-center", className)}>
      <p className="w-fit rounded-full border border-primary/20 bg-primary/5 px-3 py-1 text-xs font-medium text-primary">{eyebrow}</p>
      <h2 id={id} className="text-3xl font-bold tracking-tight text-balance sm:text-4xl lg:text-5xl">
        {title}
      </h2>
      {lede && <p className="text-lg text-pretty text-muted-foreground">{lede}</p>}
    </div>
  )
}

/** Shared section frame: width, gutters, and room under the sticky header for anchor jumps. */
export function Section({ id, className, children, labelledBy }: { id?: string; className?: string; children: React.ReactNode; labelledBy?: string }) {
  return (
    <section id={id} aria-labelledby={labelledBy} className={cn("scroll-mt-16 py-20 sm:py-28 lg:py-32", className)}>
      <div className="mx-auto w-full max-w-7xl px-4 sm:px-6 lg:px-8">{children}</div>
    </section>
  )
}

/** A dot grid, faded at the edges. Tokens only, no image. */
export function DotGrid({ className }: { className?: string }) {
  return (
    <div
      aria-hidden
      className={cn(
        "pointer-events-none absolute inset-0 -z-10 [background-image:radial-gradient(color-mix(in_oklch,var(--primary)_30%,transparent)_1px,transparent_1px)] [background-size:16px_16px] [mask-image:radial-gradient(ellipse_60%_50%_at_50%_30%,black,transparent)]",
        className
      )}
    />
  )
}
