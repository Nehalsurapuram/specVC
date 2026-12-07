const FALLBACK = "/overview"
const BASE = "https://webintentos.invalid"

/**
 * The path to open after sign-in, or /overview. Only a same-site path is
 * followed: the value is parsed as a URL against a placeholder origin, so
 * anything a browser would read as another origin ("//host", "/\host",
 * "/\t/host", "https:host") resolves off that origin and is refused. Control
 * characters are refused outright because browsers silently strip them.
 * Used on the server and in the browser.
 */
export function safeNext(next: string | null | undefined): string {
  // eslint-disable-next-line no-control-regex
  if (!next || !next.startsWith("/") || /[\u0000-\u001f\u007f\\]/.test(next)) return FALLBACK
  try {
    const url = new URL(next, BASE)
    if (url.origin !== BASE) return FALLBACK
    return `${url.pathname}${url.search}${url.hash}`
  } catch {
    return FALLBACK
  }
}
