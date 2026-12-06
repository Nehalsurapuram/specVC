import { CheckIcon } from "lucide-react"
import Link from "next/link"

import { BrandLogo } from "@/components/chronicle/brand-logo"

const POINTS = [
  "Describe the outcome; the plan is built from registered, validated tools",
  "Every action is permission-checked on the server and written to the audit trail",
  "Risky changes wait for your approval, and failures are retried or rolled back",
]

/** The sign-in frame: a quiet slate panel beside the form on wide screens, the form alone on small ones. */
export function AuthShell({ children, note }: { children: React.ReactNode; note?: React.ReactNode }) {
  return (
    <div className="grid min-h-svh bg-background lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <aside className="relative isolate hidden flex-col justify-between overflow-hidden bg-(--auth-panel) p-10 text-(--auth-panel-foreground) lg:flex">
        <div
          aria-hidden
          className="absolute inset-0 -z-10 [background-image:radial-gradient(var(--auth-panel-foreground)_1px,transparent_1px)] [background-size:22px_22px] opacity-15 [mask-image:radial-gradient(ellipse_70%_60%_at_30%_60%,black,transparent)]"
        />
        <Link href="/" className="w-fit">
          <BrandLogo />
        </Link>
        <div className="mt-auto flex max-w-md flex-col gap-6 pb-10">
          <p className="text-3xl leading-tight font-semibold tracking-tight text-balance">Stop navigating. Start accomplishing.</p>
          <ul className="flex flex-col gap-3 text-sm opacity-80">
            {POINTS.map((point) => (
              <li key={point} className="flex gap-3">
                <CheckIcon className="mt-0.5 size-4 shrink-0" aria-hidden />
                {point}
              </li>
            ))}
          </ul>
        </div>
        <p className="text-xs opacity-60">All business data in this workspace is synthetic. No real payments are made.</p>
      </aside>

      <main className="flex flex-col px-4 py-8 sm:px-8">
        <Link href="/" className="w-fit lg:hidden">
          <BrandLogo />
        </Link>
        <div className="flex flex-1 items-center justify-center py-10">
          <div className="w-full max-w-sm">{children}</div>
        </div>
        {note && <div className="text-center text-xs text-muted-foreground">{note}</div>}
      </main>
    </div>
  )
}

export function AuthHeader({ title, description }: { title: string; description: React.ReactNode }) {
  return (
    <div className="mb-8 flex flex-col gap-2">
      <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
      <p className="text-sm text-muted-foreground">{description}</p>
    </div>
  )
}
