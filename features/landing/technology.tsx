import { Section, SectionHeading } from "./section-heading"

const STACK: { name: string; role: string }[] = [
  { name: "Next.js App Router", role: "Pages, server routes and actions" },
  { name: "TypeScript", role: "Strict types end to end" },
  { name: "Tailwind CSS", role: "Styling with theme tokens" },
  { name: "shadcn/ui", role: "Accessible interface primitives" },
  { name: "PostgreSQL on Neon", role: "Business data and audit log" },
  { name: "Drizzle ORM", role: "Typed queries and migrations" },
  { name: "Vercel AI SDK", role: "Provider-agnostic interpretation" },
  { name: "Zod", role: "Intent and tool input schemas" },
  { name: "React Flow", role: "Workflow graphs in the app" },
  { name: "Zustand", role: "Client workflow state" },
  { name: "Lucide", role: "Icons" },
]

export function Technology() {
  return (
    <Section id="technology" className="bg-muted/50" labelledBy="technology-title">
      <SectionHeading
        id="technology-title"
        eyebrow="Technology"
        title="An open, typed stack"
        lede="The libraries and services WebIntentOS is built with. Swap the AI provider or the database host through environment variables."
      />
      <ul className="mx-auto mt-16 grid max-w-5xl gap-px overflow-hidden rounded-2xl border bg-border shadow-(--surface-shadow) sm:grid-cols-2 lg:grid-cols-3">
        {STACK.map((item) => (
          <li key={item.name} className="flex flex-col gap-1 bg-card px-5 py-4">
            <span className="font-medium">{item.name}</span>
            <span className="text-sm text-muted-foreground">{item.role}</span>
          </li>
        ))}
        <li aria-hidden className="hidden bg-card sm:block" />
      </ul>
    </Section>
  )
}
