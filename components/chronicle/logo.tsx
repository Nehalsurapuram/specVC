import { cn } from "@/lib/utils"

/**
 * WebIntentOS mark: a tile in the theme's primary colour holding a cursor
 * arrow that resolves into a step path, intent becoming action. Drawn with
 * the primary tokens, so it follows the customizer.
 */
export function WebIntentMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={cn("size-4 shrink-0", className)}>
      <rect width="24" height="24" rx="6.5" className="fill-primary" />
      <path d="M7 6.5l4.6 11 1.6-4.6 4.6-1.6z" fill="none" strokeWidth="1.9" strokeLinejoin="round" className="stroke-primary-foreground" />
      <circle cx="17.4" cy="17.4" r="1.7" className="fill-primary-foreground" />
    </svg>
  )
}
