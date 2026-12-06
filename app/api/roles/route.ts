import { handler, json } from "@/lib/api/http"
import { roleMatrix } from "@/lib/queries/users"

/** GET /api/roles: every role, every permission and which role holds which, read from the database. */
export const GET = handler("users:read", async ({ db }) => json(await roleMatrix(db)))
