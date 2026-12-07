/**
 * One-shot "run this command now" hand-off from the ⌘K palette to the Studio.
 *
 * The palette stores a fresh nonce in sessionStorage and links to
 * /studio?prompt=…&autorun=<nonce>. The Studio runs the command only if the
 * nonce matches, then forgets it. A link from anywhere else (an email, another
 * site) cannot set this tab's sessionStorage, so it can prefill the Studio
 * but never run anything without the user pressing Run.
 */
const KEY = "webintentos:autorun"

export function issueAutorun(): string {
  const nonce = crypto.randomUUID()
  try {
    sessionStorage.setItem(KEY, nonce)
  } catch {
    // Storage unavailable: the Studio will prefill without running.
  }
  return nonce
}

export function consumeAutorun(nonce: string | null): boolean {
  if (!nonce) return false
  try {
    if (sessionStorage.getItem(KEY) !== nonce) return false
    sessionStorage.removeItem(KEY)
    return true
  } catch {
    return false
  }
}
