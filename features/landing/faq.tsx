import { CircleHelpIcon } from "lucide-react"

import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from "@/components/ui/accordion"

import { Section, SectionHeading } from "./section-heading"

const FAQS: { question: string; answer: React.ReactNode }[] = [
  {
    question: "Do I need an AI API key?",
    answer:
      "No. Without a key, a built-in deterministic rule interpreter turns supported objectives into intents. Add a key for any provider the Vercel AI SDK supports to handle freer phrasing; if the model call fails or times out, the rule interpreter takes over.",
  },
  {
    question: "Is any of the data real?",
    answer: "No. Customers, orders, transactions, inventory and tickets are synthetic records generated for demonstration. No real payments are processed.",
  },
  {
    question: "How do permissions work?",
    answer:
      "Every user has a role: Admin, Manager or Viewer. Grants live in the database and the server checks them before every workflow step. Viewers can read and run read-only workflows; Managers can also make operational changes and exports; Admins can additionally manage users. Risky changes need explicit approval on top of that.",
  },
  {
    question: "Can the model run arbitrary queries or code?",
    answer:
      "No. It can only choose tools from a fixed registry and fill inputs that are validated against a schema. It never generates SQL or code, and database content is never sent to it, so text stored in a record cannot instruct it.",
  },
  {
    question: "What happens when a step fails?",
    answer:
      "Transient errors are retried with bounded exponential backoff. If a step still fails, the workflow stops, writes that already completed are compensated, and the whole sequence is recorded in the audit trail.",
  },
  {
    question: "How do I run it locally?",
    answer: (
      <>
        Clone the repository, run <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs text-foreground">npm install</code>, then{" "}
        <code className="rounded bg-muted px-1 py-0.5 font-mono text-xs text-foreground">npm run dev</code>. With no database URL set, an embedded PostgreSQL is created and seeded
        on first use, and the sign-in page offers demo accounts for each role.
      </>
    ),
  },
]

export function Faq() {
  return (
    <Section id="faq" labelledBy="faq-title">
      <SectionHeading id="faq-title" eyebrow="FAQ" title="Frequently asked questions" lede="Straight answers about how WebIntentOS works and what it does not do." />
      <Accordion className="mx-auto mt-16 flex max-w-3xl flex-col gap-3">
        {FAQS.map((item) => (
          <AccordionItem key={item.question} value={item.question} className="rounded-xl border bg-card px-5 shadow-(--surface-shadow) not-last:border-b">
            <AccordionTrigger className="items-center gap-3 py-4 text-base hover:no-underline">
              <span className="flex flex-1 items-center gap-3">
                <span className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                  <CircleHelpIcon className="size-4" aria-hidden />
                </span>
                {item.question}
              </span>
            </AccordionTrigger>
            <AccordionContent className="ps-10 text-pretty text-muted-foreground">{item.answer}</AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    </Section>
  )
}
