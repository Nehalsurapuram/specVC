import { json, publicHandler } from "@/lib/api/http"
import { writeAudit } from "@/lib/audit"
import { getActor } from "@/lib/auth/session"
import { endSession } from "@/lib/auth/sign-in"
import { getDb } from "@/lib/db"

export const POST = publicHandler(async () => {
  const actor = await getActor()
  await endSession()
  if (actor) await writeAudit(await getDb(), { actor, source: "ui", action: "auth.sign_out", status: "success", permissionDecision: "not_required" })
  return json({ ok: true })
})
