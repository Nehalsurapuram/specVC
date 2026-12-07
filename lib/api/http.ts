import "server-only"

import { NextResponse } from "next/server"
import { z } from "zod"

import { writeAudit } from "@/lib/audit"
import { can } from "@/lib/auth/actor"
import type { Permission } from "@/lib/auth/permissions"
import { getActor } from "@/lib/auth/session"
import { getDb, type Database } from "@/lib/db"
import { errorFields, logEvent } from "@/lib/observability/log"
import type { Actor } from "@/lib/tools/types"
import { classifyError, WorkflowError } from "@/lib/workflow/errors"

export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown
  ) {
    super(message)
  }
}

export function json<T>(data: T, init?: ResponseInit) {
  return NextResponse.json(data, init)
}

function errorResponse(error: unknown) {
  if (error instanceof ApiError) {
    return NextResponse.json(
      {
        error: {
          code: error.code,
          message: error.message,
          details: error.details,
        },
      },
      { status: error.status }
    )
  }
  if (error instanceof z.ZodError) {
    return NextResponse.json(
      {
        error: {
          code: "invalid_arguments",
          message: "The request is not valid.",
          details: z.flattenError(error),
        },
      },
      { status: 400 }
    )
  }
  const classified =
    error instanceof WorkflowError ? error : classifyError(error)
  const status =
    classified.kind === "not_found"
      ? 404
      : classified.kind === "permission_denied"
        ? 403
        : classified.kind === "conflict"
          ? 409
          : classified.kind === "invalid_arguments" ||
              classified.kind === "precondition_failed"
            ? 400
            : classified.kind === "database_unavailable"
              ? 503
              : 500
  if (status >= 500)
    logEvent("error", "http.error", {
      status,
      kind: classified.kind,
      ...errorFields(error),
    })
  const hidden = status >= 500 && classified.kind === "internal"
  return NextResponse.json(
    {
      error: {
        code: classified.kind,
        message: hidden
          ? "Something went wrong on the server."
          : classified.message,
        details: hidden ? undefined : classified.details,
      },
    },
    { status }
  )
}

/**
 * Rejects cross-site writes: a mutating request must come from this origin.
 * The session cookie is SameSite=Lax as well; this is the second lock.
 */
function assertSameOrigin(request: Request) {
  if (request.method === "GET" || request.method === "HEAD") return
  const origin = request.headers.get("origin")
  if (!origin) return
  const host =
    request.headers.get("x-forwarded-host") ?? request.headers.get("host")
  try {
    if (new URL(origin).host !== host)
      throw new ApiError(403, "forbidden", "Cross-site request refused.")
  } catch (error) {
    if (error instanceof ApiError) throw error
    throw new ApiError(403, "forbidden", "Cross-site request refused.")
  }
}

export interface Handled<P> {
  request: Request
  actor: Actor
  db: Database
  params: P
}

/**
 * Wraps a route handler: same-origin check, authentication, a server-side
 * permission check (recorded in the audit trail when denied) and uniform errors.
 */
/** Adds a request id header and writes one structured log line per API request (method, path, status, duration, user). */
async function observed(
  request: Request,
  userId: () => string | null,
  produce: () => Promise<Response>
): Promise<Response> {
  const started = performance.now()
  const requestId = request.headers.get("x-vercel-id") ?? crypto.randomUUID()
  const response = await produce()
  const durationMs = Math.round(performance.now() - started)
  const path = new URL(request.url).pathname
  // Server-sent event streams are logged by the engine when the run ends.
  if (!response.headers.get("content-type")?.includes("text/event-stream")) {
    logEvent(
      response.status >= 500
        ? "error"
        : response.status >= 400
          ? "warn"
          : "info",
      "http.request",
      {
        requestId,
        method: request.method,
        path,
        status: response.status,
        durationMs,
        userId: userId(),
      }
    )
  }
  try {
    response.headers.set("x-request-id", requestId)
  } catch {
    // Some responses have immutable headers; the log line still carries the id.
  }
  return response
}

export function handler<P = Record<string, string>>(
  permission: Permission | null,
  run: (ctx: Handled<P>) => Promise<Response>
) {
  return async (request: Request, context: { params: Promise<P> }) => {
    let userId: string | null = null
    return observed(
      request,
      () => userId,
      async () => {
        try {
          assertSameOrigin(request)
          const actor = await getActor()
          if (!actor)
            throw new ApiError(401, "unauthenticated", "Sign in to continue.")
          userId = actor.id
          const db = await getDb()
          if (permission && !can(actor, permission)) {
            await writeAudit(db, {
              actor,
              source: "ui",
              action: "permission.denied",
              status: "denied",
              permissionDecision: "denied",
              params: {
                method: request.method,
                path: new URL(request.url).pathname,
                permission,
              },
            })
            throw new ApiError(
              403,
              "permission_denied",
              `Your role (${actor.role}) does not have the ${permission} permission.`
            )
          }
          return await run({ request, actor, db, params: await context.params })
        } catch (error) {
          return errorResponse(error)
        }
      }
    )
  }
}

/** A handler that needs no session (sign-in). Still same-origin checked. */
export function publicHandler(run: (request: Request) => Promise<Response>) {
  return async (request: Request) =>
    observed(
      request,
      () => null,
      async () => {
        try {
          assertSameOrigin(request)
          return await run(request)
        } catch (error) {
          return errorResponse(error)
        }
      }
    )
}

export async function readJson<S extends z.ZodType>(
  request: Request,
  schema: S
): Promise<z.infer<S>> {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    throw new ApiError(
      400,
      "invalid_arguments",
      "The request body must be JSON."
    )
  }
  return schema.parse(body)
}
