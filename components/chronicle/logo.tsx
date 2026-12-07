import { cn } from "@/lib/utils"

/**
 * The WebIntentOS logo: a heavy, tilted cream "W" with an ink drop shadow.
 * Its colours are the fixed brand tokens (--brand-*) from app/globals.css, so
 * the logo looks the same in every theme and customizer preset.
 */
const W_PATH = "M5 7h7l2.5 14 3-14h5l3 14 2.5-14h7l-5 26h-6.5L20 19l-3.5 14H10z"
const TILT = "translate(20 20) rotate(-8) skewX(-12) translate(-20 -20)"

function Glyph() {
  return (
    <g transform={TILT}>
      <path d={W_PATH} transform="translate(2.2 2.6)" className="fill-(--brand-ink)" />
      <path d={W_PATH} strokeWidth="1.3" strokeLinejoin="round" className="fill-(--brand-cream) stroke-(--brand-ink)" />
    </g>
  )
}

/** The bare "W", for surfaces that are already brand yellow (landing page, sign-in hero). */
export function WebIntentGlyph({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" aria-hidden className={cn("size-8 shrink-0", className)}>
      <Glyph />
    </svg>
  )
}

/** The "W" on its yellow tile, for every other surface (sidebar, top bar, error pages). */
export function WebIntentMark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" aria-hidden className={cn("size-8 shrink-0", className)}>
      <rect width="40" height="40" rx="10" className="fill-(--brand-yellow)" />
      <g transform="translate(3 2) scale(0.85)">
        <Glyph />
      </g>
    </svg>
  )
}
