// Accessibility audit: loads every screen of a running build in headless Chromium, in light and dark
// themes, and runs axe-core (WCAG 2.0/2.1/2.2 A and AA rules) on it.
//
//   npm run build && npm start          # in one terminal
//   node scripts/a11y.mjs               # in another (A11Y_BASE=http://localhost:3000 by default)
//
// Exits with 1 when any violation is found, so it can gate CI.

import { readFileSync } from "node:fs"
import { createRequire } from "node:module"

import { launch, Page, sleep } from "./benchmark/browser.mjs"

const BASE = process.env.A11Y_BASE ?? "http://localhost:3000"
const AXE = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8")
const PUBLIC = ["/", "/sign-in"]
const SIGNED_IN = ["/overview", "/studio", "/workflows", "/impact", "/transactions", "/customers", "/orders", "/inventory", "/tickets", "/reports", "/history", "/audit", "/users", "/settings/account", "/settings/appearance"]

const response = await fetch(`${BASE}/api/auth/demo`, { method: "POST", headers: { "content-type": "application/json", origin: BASE }, body: JSON.stringify({ role: "admin" }) })
if (!response.ok) throw new Error(`Demo sign-in failed (${response.status}). Is the app running at ${BASE}?`)
const [cookieName, cookieValue] = response.headers.getSetCookie()[0].split(";")[0].split("=")

const { send, close } = await launch({ port: 9381 })
await send("Network.enable")
const page = new Page(send)
let total = 0

async function audit(path, theme) {
  await page.goto(`${BASE}${path}`)
  await page.waitFor(`document.readyState === "complete"`, { timeout: 60_000 })
  await sleep(1200) // client data and animations settle
  await page.eval(AXE)
  const violations = await page.eval(`axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] } })
    .then((r) => r.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.slice(0, 2).map((n) => n.html.replace(/\s+/g, " ").slice(0, 220) + " — " + ((n.any[0] || n.all[0] || n.none[0] || {}).message || "")), count: v.nodes.length })))`)
  total += violations.length
  console.log(`${violations.length ? "✗" : "✓"} ${theme.padEnd(5)} ${path}${violations.length ? "" : ": no violations"}`)
  for (const v of violations) console.log(`    [${v.impact}] ${v.id}: ${v.help} (${v.count}×)\n      ${v.nodes.join("\n      ")}`)
}

for (const theme of ["light", "dark"]) {
  await page.goto(`${BASE}/sign-in`)
  await page.waitFor(`document.readyState === "complete"`)
  await page.eval(`localStorage.setItem("theme", ${JSON.stringify(theme)})`)
  await send("Network.clearBrowserCookies")
  for (const path of PUBLIC) await audit(path, theme)
  await page.setCookie(cookieName, cookieValue, BASE)
  for (const path of SIGNED_IN) await audit(path, theme)
}

await close()
console.log(total ? `\n${total} violation group(s).` : "\nNo violations.")
process.exit(total ? 1 : 0)
