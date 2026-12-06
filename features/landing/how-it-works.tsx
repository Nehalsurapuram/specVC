import { AppWindowIcon, GitBranchIcon, KeyRoundIcon, type LucideIcon, PlayIcon, SparklesIcon } from "lucide-react"

import { Section, SectionHeading } from "./section-heading"

const STAGES: { icon: LucideIcon; title: string; description: string; output: string }[] = [
  {
    icon: SparklesIcon,
    title: "Interpret",
    description: "The objective becomes a structured intent: module, operation, filters and risk. The model, or the rule interpreter, can only fill a schema.",
    output: "Validated intent",
  },
  {
    icon: GitBranchIcon,
    title: "Plan",
    description: "The planner picks the shortest valid chain of registered tools and marks which steps can run in parallel.",
    output: "Typed workflow",
  },
  {
    icon: KeyRoundIcon,
    title: "Authorize",
    description: "Before every step the server checks your role's grants. Risky changes pause until someone approves them.",
    output: "Allowed or blocked",
  },
  {
    icon: PlayIcon,
    title: "Execute & verify",
    description: "Steps run against PostgreSQL with timeouts, bounded retries and idempotency keys, then the result is read back to confirm it.",
    output: "Verified results",
  },
  {
    icon: AppWindowIcon,
    title: "Update the app",
    description: "The interface itself changes: the right page opens with filters applied, records selected and exports downloaded.",
    output: "Real app state",
  },
]

export function HowItWorks() {
  return (
    <Section id="how-it-works" className="bg-muted/50" labelledBy="how-it-works-title">
      <SectionHeading
        id="how-it-works-title"
        eyebrow="How it works"
        title="From an objective to a finished task, in five checked stages"
        lede="This is not a chat window on top of your app. Every request goes through the same pipeline, and each stage can stop it."
      />
      <ol className="relative mt-16 grid gap-4 sm:grid-cols-2 lg:grid-cols-5 lg:gap-5">
        <span aria-hidden className="absolute inset-x-[10%] top-11 hidden h-px bg-border lg:block" />
        {STAGES.map((stage, index) => (
          <li key={stage.title} className="relative flex flex-col gap-4 rounded-2xl border bg-card p-6 shadow-(--surface-shadow)">
            <div className="flex items-center justify-between">
              <span className="flex size-10 items-center justify-center rounded-xl border border-primary/15 bg-primary/10 text-primary">
                <stage.icon className="size-5" aria-hidden />
              </span>
              <span className="num text-xs text-muted-foreground">0{index + 1}</span>
            </div>
            <h3 className="text-lg font-semibold tracking-tight">{stage.title}</h3>
            <p className="text-sm text-pretty text-muted-foreground">{stage.description}</p>
            <p className="mt-auto border-t pt-3 text-xs font-medium text-foreground/80">
              <span className="text-muted-foreground">Output: </span>
              {stage.output}
            </p>
          </li>
        ))}
      </ol>
    </Section>
  )
}
