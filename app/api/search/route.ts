import { z } from "zod"

import { handler, json } from "@/lib/api/http"
import { globalSearch } from "@/lib/queries/search"

export const GET = handler(null, async ({ request, actor, db }) => {
  const q = z.string().trim().min(2).max(80).safeParse(new URL(request.url).searchParams.get("q"))
  if (!q.success) return json([])
  return json(await globalSearch(db, q.data, actor.permissions))
})
