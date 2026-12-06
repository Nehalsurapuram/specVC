import { CheckIcon, FileLockIcon, KeyRoundIcon, LockKeyholeIcon, type LucideIcon, MinusIcon, ScrollTextIcon, ServerIcon, ShieldAlertIcon } from "lucide-react"

import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table"

import { Section, SectionHeading } from "./section-heading"

const GUARANTEES: { icon: LucideIcon; title: string; description: string }[] = [
  {
    icon: ServerIcon,
    title: "Checked on the server, every step",
    description: "Role grants are read from the database and checked before each tool runs, not once per request and never in the browser.",
  },
  {
    icon: ShieldAlertIcon,
    title: "Confirmation for risky changes",
    description: "Destructive, financial and bulk writes pause with a plain summary and only continue after explicit approval.",
  },
  {
    icon: ScrollTextIcon,
    title: "Append-only audit log",
    description: "Interpretations, permission decisions, approvals, retries and results are recorded and never edited afterwards.",
  },
  {
    icon: FileLockIcon,
    title: "Prompt-injection resistant by design",
    description: "The model only picks registered tools and fills schema-validated inputs. It never writes SQL or code, and database content is never sent to it.",
  },
  {
    icon: LockKeyholeIcon,
    title: "Secrets stay on the server",
    description: "Database URLs, session secrets and AI provider keys are read server-side only and never shipped to the client.",
  },
  {
    icon: KeyRoundIcon,
    title: "Idempotent, verified writes",
    description: "Writes carry idempotency keys and are read back after they run, so a retry cannot apply the same change twice.",
  },
]

const ROLES = ["Admin", "Manager", "Viewer"] as const

const MATRIX: { action: string; grants: [boolean, boolean, boolean] }[] = [
  { action: "View dashboards and records", grants: [true, true, true] },
  { action: "Run read-only workflows", grants: [true, true, true] },
  { action: "Export CSV and generate reports", grants: [true, true, false] },
  { action: "Create restock tasks, adjust stock", grants: [true, true, false] },
  { action: "Update order and ticket status", grants: [true, true, false] },
  { action: "Read the audit trail", grants: [true, true, false] },
  { action: "Manage users and roles", grants: [true, false, false] },
]

export function Security() {
  return (
    <Section id="security" labelledBy="security-title">
      <SectionHeading
        id="security-title"
        eyebrow="Security & permissions"
        title="The model suggests. The server decides."
        lede="Language understanding is the only part a model touches. Authorization, execution and verification are deterministic code you can read."
      />
      <div className="mt-16 grid gap-10 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)] lg:gap-12">
        <ul className="grid gap-x-8 gap-y-8 sm:grid-cols-2">
          {GUARANTEES.map((item) => (
            <li key={item.title} className="flex gap-3">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <item.icon className="size-4" aria-hidden />
              </span>
              <div className="flex flex-col gap-1">
                <h3 className="font-semibold tracking-tight">{item.title}</h3>
                <p className="text-sm text-pretty text-muted-foreground">{item.description}</p>
              </div>
            </li>
          ))}
        </ul>

        <div className="flex flex-col overflow-hidden rounded-2xl border bg-card shadow-(--surface-shadow)">
          <div className="border-b px-5 py-4">
            <h3 id="permission-matrix" className="font-semibold tracking-tight">
              Default role permissions
            </h3>
            <p className="mt-1 text-sm text-muted-foreground">Seeded into the database and checked before every step. Risky writes still need approval.</p>
          </div>
          <Table aria-labelledby="permission-matrix">
            <TableHeader>
              <TableRow>
                <TableHead className="ps-5">Action</TableHead>
                {ROLES.map((role) => (
                  <TableHead key={role} className="text-center last:pe-5">
                    {role}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {MATRIX.map((row) => (
                <TableRow key={row.action}>
                  <TableCell className="ps-5 whitespace-normal">{row.action}</TableCell>
                  {row.grants.map((allowed, index) => (
                    <TableCell key={ROLES[index]} className="text-center last:pe-5">
                      {allowed ? (
                        <CheckIcon className="mx-auto size-4 text-success" aria-label="Allowed" />
                      ) : (
                        <MinusIcon className="mx-auto size-4 text-muted-foreground/60" aria-label="Not allowed" />
                      )}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </div>
    </Section>
  )
}
