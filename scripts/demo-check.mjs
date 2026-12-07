// Demo check: runs the five scenarios from HACKATHON_DEMO.md against a running WebIntentOS and
// verifies each effect (records, navigation, approvals, denials, retries, CSV downloads), not only statuses.
//
//   npm run demo-check                                                   # http://localhost:3000
//   DEMO_BASE=https://webintentos-beige.vercel.app npm run demo-check    # the live site
//
// It signs in with the one-click demo accounts (DEMO_LOGIN_ENABLED must not be "false") and leaves
// a few records behind on the target: one saved monthly report, five workflow runs and their audit
// entries. Scenario 2 rolls its restock tasks back. Exits with 1 if any check fails.
const BASE = (process.env.DEMO_BASE ?? "http://localhost:3000").replace(/\/$/, "")
console.log(`Demo check against ${BASE}`)
const H = { origin: BASE, "content-type": "application/json" }
const results = []

async function signIn(role) {
  const r = await fetch(`${BASE}/api/auth/demo`, { method: "POST", headers: H, body: JSON.stringify({ role }) })
  if (!r.ok) throw new Error(`demo sign-in ${role}: ${r.status}`)
  return r.headers.getSetCookie()[0].split(";")[0]
}
async function api(cookie, method, path, body) {
  const r = await fetch(`${BASE}${path}`, { method, headers: { ...H, cookie }, body: body === undefined ? undefined : JSON.stringify(body) })
  const text = await r.text()
  let json = null
  try { json = JSON.parse(text) } catch { json = text }
  return { status: r.status, json, headers: r.headers, text }
}
async function run(cookie, id) {
  const r = await fetch(`${BASE}/api/workflows/${id}/run`, { method: "POST", headers: { ...H, cookie } })
  const events = (await r.text()).split("\n\n").map((b) => b.split("\n").find((l) => l.startsWith("data: "))).filter(Boolean).map((l) => JSON.parse(l.slice(6)))
  return { events, status: events.findLast((e) => e.type === "done")?.status ?? `http_${r.status}`, summary: events.findLast((e) => e.type === "done")?.summary ?? "" }
}
const list = async (cookie, resource, filters, pageSize = 1) => (await api(cookie, "GET", `/api/data/${resource}?query=${encodeURIComponent(JSON.stringify({ pageSize, filters }))}`)).json
const plan = (workflow) => workflow.steps?.map((s) => s.tool).join(" → ")
const actionsOf = (events) => events.filter((e) => e.type === "action").map((e) => e.action)
function check(scenario, label, ok, detail = "") {
  results.push({ scenario, label, ok })
  console.log(`  ${ok ? "✓" : "✗"} ${label}${detail ? `: ${detail}` : ""}`)
}
async function create(cookie, command, simulateFailure = false) {
  const created = await api(cookie, "POST", "/api/workflows", { command, simulateFailure })
  return { ...created, workflow: created.json?.workflow }
}
async function csvRows(cookie, url) {
  const r = await api(cookie, "GET", url)
  return { status: r.status, rows: r.text.trim().split("\n").length - 1 }
}

const viewer = await signIn("viewer")
const manager = await signIn("manager")
const admin = await signIn("admin")

console.log("\nScenario 1 — Viewer: Find all failed transactions from the last seven days.")
{
  const c = await create(viewer, "Find all failed transactions from the last seven days.")
  console.log(`  plan: ${plan(c.workflow)}`)
  const r = await run(viewer, c.workflow.id)
  check(1, "completed", r.status === "completed", r.summary)
  const nav = actionsOf(r.events).find((a) => a.type === "navigate")
  check(1, "opens Transactions with status=failed and a date range", nav?.page === "transactions" && String(nav.params.status) === "failed" && !!nav.params.from && !!nav.params.to, JSON.stringify(nav?.params))
  const shown = await list(viewer, "transactions", { status: ["failed"], from: [nav.params.from], to: [nav.params.to] })
  check(1, "the filtered screen has records", (shown?.total ?? 0) > 0, `${shown?.total} failed transactions`)
}

console.log("\nScenario 2 — Manager: Identify products with low inventory and create restocking tasks.")
{
  const before = (await list(manager, "tasks", { status: ["open"] }))?.total
  const c = await create(manager, "Identify products with low inventory and create restocking tasks.")
  console.log(`  plan: ${plan(c.workflow)}`)
  let r = await run(manager, c.workflow.id)
  const confirmation = r.events.findLast((e) => e.type === "confirmation")
  check(2, "pauses for approval", r.status === "awaiting_approval" && !!confirmation, confirmation?.summary)
  const unchanged = (await list(manager, "tasks", { status: ["open"] }))?.total
  check(2, "nothing written before approval", unchanged === before, `${before} open tasks before, ${unchanged} while waiting`)
  await api(manager, "POST", `/api/workflows/${c.workflow.id}/confirmations/${confirmation.confirmationId}`, { decision: "approved" })
  r = await run(manager, c.workflow.id)
  check(2, "completed after approval", r.status === "completed", r.summary)
  const verified = r.events.filter((e) => e.type === "step" && e.verification).map((e) => e.verification)
  check(2, "created tasks re-read and verified", verified.length > 0 && verified.every((v) => v.ok), verified.map((v) => v.message).join("; "))
  const after = (await list(manager, "tasks", { status: ["open"] }))?.total
  check(2, "open tasks increased", after > before, `${before} → ${after}`)
  const nav = actionsOf(r.events).find((a) => a.type === "navigate")
  check(2, "opens Inventory", nav?.page === "inventory", JSON.stringify(nav))
  const rolled = await api(manager, "POST", `/api/workflows/${c.workflow.id}/rollback`)
  const restored = (await list(manager, "tasks", { status: ["open"] }))?.total
  check(2, "roll back cancels exactly those tasks", rolled.json?.status === "rolled_back" && restored === before, `status ${rolled.json?.status}, open tasks back to ${restored}`)
}

console.log("\nScenario 3 — Viewer: Cancel order <pending order>")
{
  const order = (await list(admin, "orders", { status: ["pending"] }))?.rows?.[0]
  if (!order) throw new Error("No pending order to try to cancel. Reseed the business data (npm run db:reseed).")
  const c = await create(viewer, `Cancel order ${order.number}`)
  check(3, "denied on the server before anything runs", c.workflow?.status === "denied", c.json?.message ?? c.workflow?.status)
  const runAttempt = await fetch(`${BASE}/api/workflows/${c.workflow.id}/run`, { method: "POST", headers: { ...H, cookie: viewer } })
  check(3, "run API refuses the denied workflow", runAttempt.status >= 400, `HTTP ${runAttempt.status}`)
  const patch = await api(viewer, "PATCH", `/api/data/orders/${order.id}`, { status: "cancelled", confirmed: true })
  check(3, "direct write as viewer refused", patch.status === 403, `HTTP ${patch.status}`)
  const still = (await api(admin, "GET", `/api/data/orders/${order.id}`)).json
  const status = still?.status ?? still?.record?.status ?? still?.order?.status
  check(3, "order still pending", status === "pending", `${order.number}: ${status}`)
  const audit = await list(admin, "audit", {}, 20)
  const denial = audit?.rows?.find((row) => row.action === "permission.denied")
  check(3, "denial recorded in the audit log", !!denial, denial ? `${denial.action} by ${denial.userName ?? denial.userId ?? "viewer"}` : "not found in the latest 20 entries")
}

console.log("\nScenario 4 — Manager: Show pending orders and export them as CSV (inject one transient failure)")
{
  const c = await create(manager, "Show pending orders and export them as CSV.", true)
  console.log(`  plan: ${plan(c.workflow)}`)
  const r = await run(manager, c.workflow.id)
  const retrying = r.events.filter((e) => e.type === "step" && e.status === "retrying")
  check(4, "first attempt fails and is retried", retrying.length === 1, retrying[0] ? `${retrying[0].stepKey}: ${retrying[0].error?.message ?? ""} (retry in ${retrying[0].nextRetryMs} ms)` : "no retry")
  check(4, "completed after the retry", r.status === "completed", r.summary)
  const download = actionsOf(r.events).find((a) => a.type === "download")
  const csv = download ? await csvRows(manager, download.url) : null
  check(4, "CSV served", csv?.status === 200 && csv.rows > 0, csv ? `HTTP ${csv.status}, ${csv.rows} orders` : "no download action")
}

console.log("\nScenario 5 — Manager: Generate a monthly sales report and export it as CSV")
{
  const c = await create(manager, "Generate a monthly sales report and export it as CSV")
  console.log(`  plan: ${plan(c.workflow)}`)
  const r = await run(manager, c.workflow.id)
  check(5, "completed", r.status === "completed", r.summary)
  const nav = actionsOf(r.events).find((a) => a.type === "navigate" || a.type === "open")
  check(5, "opens the saved report", nav?.page === "reports" || nav?.resource === "reports", JSON.stringify(nav))
  const download = actionsOf(r.events).find((a) => a.type === "download")
  const csv = download ? await csvRows(manager, download.url) : null
  check(5, "month's orders as CSV", csv?.status === 200 && csv.rows > 0, csv ? `HTTP ${csv.status}, ${csv.rows} rows` : "no download action")
}

const failed = results.filter((r) => !r.ok)
console.log(`\n${results.length - failed.length}/${results.length} checks passed.`)
process.exit(failed.length ? 1 : 0)
