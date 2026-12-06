import { interpretWithRules } from "./lib/intent/rules"
import { buildPlan } from "./lib/planner/index"
import { SUGGESTED_OBJECTIVES } from "./features/intent/status"
const cmds = [...SUGGESTED_OBJECTIVES, "Cancel order SO-10042", "Mark order SO-10042 as shipped", "Close ticket TCK-1042", "Resolve ticket TCK-1042", "Open the audit logs", "Show the dashboard for the last 90 days"]
for (const c of cmds) {
  const i = interpretWithRules(c)
  try { const p = buildPlan(i, [], new Date()).plan; console.log(c, "|", i.objective, "|", i.module, i.operation, "|", p.steps.map(s=>`${s.tool}${s.requiresConfirmation?"*":""}`).join(" > "), p.riskLevel) } catch (e) { console.log(c, "ERR", (e as Error).message, i.missingInformation) }
}
