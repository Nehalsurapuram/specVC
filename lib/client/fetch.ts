/**
 * Browser-side JSON helpers for the app's own API. Errors carry the server's
 * message and code, so screens can show the real reason (for example a
 * permission denial) instead of a generic failure.
 */
export class ApiRequestError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly code: string,
    readonly details?: unknown
  ) {
    super(message)
  }
}

async function parse<T>(response: Response): Promise<T> {
  const text = await response.text()
  const body = text ? (JSON.parse(text) as unknown) : null
  if (!response.ok) {
    const error = (body as { error?: { message?: string; code?: string; details?: unknown } } | null)?.error
    if (response.status === 401 && typeof window !== "undefined" && !window.location.pathname.startsWith("/sign-in")) {
      // Outside React (no router here), and a full load clears the expired session's cached data.
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination
      window.location.assign(`/sign-in?next=${encodeURIComponent(window.location.pathname + window.location.search)}`)
    }
    throw new ApiRequestError(error?.message ?? `Request failed (${response.status}).`, response.status, error?.code ?? "error", error?.details)
  }
  return body as T
}

export async function getJson<T>(url: string, init?: RequestInit): Promise<T> {
  return parse<T>(await fetch(url, { ...init, headers: { accept: "application/json", ...init?.headers } }))
}

export async function sendJson<T>(method: "POST" | "PATCH" | "PUT" | "DELETE", url: string, body?: unknown, init?: { signal?: AbortSignal }): Promise<T> {
  return parse<T>(
    await fetch(url, {
      method,
      signal: init?.signal,
      headers: { "content-type": "application/json", accept: "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  )
}

export function postJson<T = unknown>(url: string, body?: unknown, init?: { signal?: AbortSignal }): Promise<T> {
  return sendJson<T>("POST", url, body, init)
}
