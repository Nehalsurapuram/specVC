# WebIntentOS implementation plan

This plan turns the Chronicle dashboard and landing template into WebIntentOS, an
intent-native business operations app. A user states an objective in plain language.
The server turns it into a validated workflow of registered tools, checks
permissions, asks for approval where an action is risky, runs the workflow step by
step against PostgreSQL, verifies the result and updates the app's own state.

The plan was written after the existing code was inspected. The sections below give
the findings, the decisions and the build order.

## 1. What the template provides, and what changes

| Area | Template today | Decision |
| --- | --- | --- |
| Framework | Next.js 16.4 App Router, React 19.3, TypeScript 6 strict, Tailwind v4, shadcn `base-nova` on Base UI | Keep. Base UI rules apply: `render` prop, never `asChild`. |
| Vendored kit (`kit/`) | Shell, sidebar, command menu, shortcuts, data table, filters, widgets, charts, customizer, notifications | Keep and do not edit. ESLint forbids `kit/` importing app code. `lib/clock.ts` must keep `currentTime` and `DEMO_NOW`. |
| Data | In-memory sample generator (`data/`) behind a memory `DataAdapter` in `lib/data.ts` | Replace with PostgreSQL through Drizzle. `lib/data.ts` becomes a fetch adapter over `/api/data/[resource]`, so the kit's `useList`, `useRecord` and `DataTable` keep working. |
| Auth | Showcase forms with no backend; "Log out" is a link | Real sign-in with a signed session cookie (`jose`) and bcrypt passwords, `proxy.ts` route protection, server-side permission checks on every API route and tool. |
| Package manager | pnpm files, scripts with Unix env syntax | npm only (`package-lock.json`); no script uses `VAR=x cmd`, so every command runs in PowerShell. |
| Demo scaffolding | `features/demo`, static export, public demo chrome, "go further" upsell | Remove. |
| Demo pages | Analytics, Calendar, Mail, Chat, Tasks board, Pricing, FAQs, auth variants, error showcase | Remove. The chat composer and layout are reused by Intent Studio before the chat feature is deleted. |
| Landing | Chronicle marketing with invented customers, testimonials, stats and pricing | Rewrite around WebIntentOS with no fabricated claims. |
| Licence | MIT, © 2025-2026 ShadcnStore | Keep `LICENSE` unchanged and credit the template in the README. |

## 2. Stack and why

| Concern | Choice | Reason |
| --- | --- | --- |
| Database | PostgreSQL (Neon in production) through Drizzle ORM 0.45 | Required stack. |
| Driver selection | Neon serverless driver for `*.neon.tech` URLs, `node-postgres` for any other URL, embedded PGlite (WASM PostgreSQL) when `DATABASE_URL` is unset | `npm install && npm run dev` works on Windows with no Docker, WSL or account. PGlite is real PostgreSQL, so the same migrations, constraints and triggers run everywhere. |
| AI | Vercel AI SDK 7 (`generateText` with `Output.object` and a Zod schema) | Required stack. Provider chosen by `AI_PROVIDER`: `anthropic`, `openai`, `google`, `groq`, `openai-compatible` (Ollama, LM Studio, OpenRouter) or `none`. |
| No key configured | Deterministic rule interpreter | The app and all five demo scenarios work without a paid service. The UI shows which interpreter produced each plan. |
| Validation | Zod 4 on every boundary: API bodies, intent, plan, tool input and output, app actions | One schema per contract, shared by client and server where safe. |
| Workflow graph | React Flow (`@xyflow/react`) | Required stack. |
| Client state | Zustand for the run dock and app-action dispatcher; URL state (nuqs) for filters | Matches the kit. |
| Auth | Custom session: `jose` HS256 JWT in an HttpOnly cookie, bcrypt hashes, permissions loaded from the database per request | The spec allows "existing compatible authentication". Auth.js v5 is still beta and not validated against Next 16.4; a small audited session layer has fewer moving parts. |

## 3. Data model

Tables (migrations in `drizzle/`, schema in `lib/db/schema.ts`): `roles`, `permissions`,
`role_permissions`, `users`, `customers`, `products`, `inventory`, `orders`,
`order_items`, `transactions`, `support_tickets`, `tasks`, `reports`, `workflows`,
`workflow_steps`, `execution_logs`, `confirmations`, `audit_logs`.

- Text primary keys with type prefixes (`ord_00042`), foreign keys, `CHECK`
  constraints on every status column, unique business numbers, indexes on the
  filter columns, `timestamptz` everywhere.
- `audit_logs` is append-only: a trigger rejects `UPDATE` and `DELETE` for every
  connection (migration `0001_audit_append_only.sql`). The app has no update path.
- Idempotency: `workflow_steps.idempotency_key`, `tasks.idempotency_key` and
  `reports.idempotency_key` are unique, so a retried write cannot create a duplicate.
- Seed (`lib/db/seed-data.ts`): deterministic generator anchored at the current
  date: 120 customers, 36 products with inventory (8 below reorder point), about
  2,400 orders over 180 days, about 2,500 transactions including a gateway
  incident in the last week, 160 support tickets (one contains a prompt-injection
  payload to show it is treated as data), six users across three roles. All money
  is synthetic; there is no payment integration.
- Commands: `npm run db:setup`, `db:seed`, `db:reseed` (fresh business data, keeps
  users, workflows and audit trail), `db:reset`, `db:generate`.

## 4. Security model

- **Roles**: Admin (everything, including user management), Manager (operate:
  update orders and tickets, create tasks, generate reports, export, read audit),
  Viewer (read-only modules, may run read-only workflows). Permissions are
  `resource:action` strings in `lib/auth/permissions.ts`, stored in the database.
- **Server-side checks**: every API route calls `requireActor(permission)`; every
  tool declares its permissions and the engine checks them at plan time and again
  immediately before execution. Neither the client nor the model decides access.
- **Confirmation**: tools flagged destructive, financial or irreversible pause the
  workflow in `awaiting_approval` with a stored `confirmations` row. Only the
  workflow owner (or an admin) can approve; approval is checked server-side and
  expires.
- **No generated code or SQL**: the model may only choose from registered tools
  and fill their Zod-validated inputs. Queries are fixed Drizzle builders with
  bound parameters.
- **Prompt injection**: the command is delimited and labelled as untrusted data;
  a heuristic detector flags override attempts; the model's output is
  schema-constrained; database content is never sent to the model (explanations
  of failures are computed deterministically); app actions are validated against
  a page and parameter allow-list.
- **Resource ownership**: workflows, steps and confirmations are scoped to their
  owner unless the actor holds `workflows:read_all`.
- **Secrets**: keys stay in server environment variables; nothing secret has a
  `NEXT_PUBLIC_` prefix. Audit parameters pass through `redact()`.

## 5. Intent engine

1. **Interpret** (`lib/intent/`): produce an `Intent` (objective, module,
   operation, entities, filters, constraints, expected output, missing
   information, required permissions, risk, clarification question, confidence).
   The LLM path returns the intent plus a proposed plan in one structured call;
   the rule path parses dates, statuses, counts and modules deterministically.
2. **Plan** (`lib/planner/`): a deterministic template planner derives the plan
   from the intent. A model-proposed plan is accepted only if every step names a
   registered tool, its input parses against the tool schema, dependencies form
   a DAG and `$ref` references point at dependencies. The shortest valid plan
   that satisfies the intent's required outputs wins; the optimizer removes
   duplicate steps and keeps one navigation step. The source and optimizations
   are recorded on the workflow.
3. **Validate**: whole-workflow check (schemas, DAG, permissions, preconditions
   that can be known up front, risk and confirmation needs). Denied steps stop
   the workflow before anything runs and are written to the audit trail.
4. **Clarify**: ambiguous or incomplete commands return a question instead of a
   plan.

## 6. Tool registry

`lib/tools/` holds one definition per tool: name, description, Zod input and
output schemas, permissions, risk, kind (read, write, ui), confirmation rule,
preconditions, `execute`, `verify`, retry policy, timeout and optional
`compensate`. Tools: `searchTransactions`, `filterTransactions`,
`analyzeFailedTransactions`, `getCustomerDetails`, `searchCustomers`,
`searchOrders`, `analyzeFailedOrders`, `updateOrderStatus`, `checkInventory`,
`compareProducts`, `createRestockTask`, `searchSupportTickets`,
`updateTicketStatus`, `generateReport`, `exportCSV`, `navigateToPage`,
`updateDashboardFilters`.

## 7. Execution engine

`lib/workflow/engine.ts` runs a persisted workflow:

- Ready-set scheduling: every step whose dependencies completed runs; independent
  steps run in parallel.
- Each attempt: permission re-check, precondition check, `execute` under an
  `AbortSignal` timeout, output schema check, `verify` (for writes this re-reads
  the database), then persistence of output and status.
- Errors are classified (`lib/workflow/errors.ts`). Transient kinds retry with
  bounded exponential backoff and jitter; permanent kinds fail at once with
  recovery options. A permanent failure after completed writes runs their
  compensations and marks the workflow `rolled_back`.
- Idempotency keys (`workflowId:stepKey:inputHash`) make retries and resumed runs
  safe.
- Concurrency: a run claims the workflow with a conditional `UPDATE`, so two tabs
  cannot run it twice. Cancellation is a flag checked between steps and an abort
  for the running step.
- Progress streams to the browser as Server-Sent Events: workflow status, step
  status, logs, app actions, confirmation requests, result.
- Demo failure mode (`simulateFailure`) injects one transient failure into the
  first data step's first attempt, to show retry and recovery.
- Every event writes `execution_logs`; every tool call, decision and status
  change writes `audit_logs`.

## 8. App action system

Tools return typed `AppAction`s (`lib/app-actions/schema.ts`): `navigate` (registered
page and allow-listed params only), `select`, `open`, `refresh`, `download`,
`dashboard`. The server validates them before streaming; the client dispatcher
validates again, then navigates with the router, sets URL filters, selects rows,
opens detail sheets, invalidates queries and downloads exports.

## 9. Screens

Sidebar: Overview, Intent Studio, Workflows, Transactions, Customers, Orders,
Inventory, Support Tickets, Reports, Execution History, Audit Logs, Users &
Permissions, Settings. Items the role cannot use are hidden, and the server
refuses them anyway.

- **Intent Studio**: command box with suggestions, interpretation card, React Flow
  graph with live step statuses, permission and approval cards, results, failure
  and recovery panel, session history.
- **Module pages**: kit `DataTable` with URL filters, detail sheets and permitted
  actions (update order status, update ticket status, create restock task, export).
- **Execution History** and **Audit Logs**: searchable, filterable, expandable rows.
- **Overview**: KPIs and charts from SQL, workflow metrics from real executions,
  recent AI activity, quick commands.
- **Workflows**: tool catalog, templates, manual-baseline comparison.
- **Landing**: hero "Stop navigating. Start accomplishing.", simulated demo
  labelled as such, how it works, capabilities, workflow visualization, security,
  technology, launch button.

## 10. Metrics without fabrication

Success rate, average execution time, executed actions, recovered failures and
prevented unauthorized actions are SQL aggregates over `workflows`,
`workflow_steps` and `audit_logs`; they read zero until workflows run. The
manual-versus-intent comparison uses documented manual click and step counts per
scenario (`lib/metrics/baselines.ts`, explained in the README) and labels them as
baselines, next to the measured step counts of real runs.

## 11. Build order and verification

| Phase | Work | Verified by |
| --- | --- | --- |
| 1 | Inspect, write this plan | This file |
| 2 | Database schema, migrations, seed, drivers, npm scripts, env | Migrate and seed against PGlite; constraint and trigger checks |
| 3 | Auth, RBAC, shell fork, rebrand, demo removal, module APIs and pages | Typecheck, lint, API smoke tests per role |
| 4 | Tool registry | Unit tests for inputs, permissions, verification |
| 5 | Interpreter and planner | Planner tests for every example command |
| 6 | Execution engine | Engine tests: retry, permanent failure, denial, approval, compensation, idempotency |
| 7 | Intent Studio, React Flow, app-action dispatcher | Manual run of the five scenarios |
| 8 | Execution History, Audit Logs | Filters and expandable details against real runs |
| 9 | Overview, Workflows page, landing | Real aggregates, no invented content |
| 10 | Tests, lint, typecheck, production build, README | `npm run lint`, `npm run typecheck`, `npm test`, `npm run build` all pass |

## 12. Known limits (carried into the README)

- PGlite is for local use; deploy with Neon or another hosted PostgreSQL.
- The rule interpreter covers the documented command families; open-ended
  phrasing needs an LLM provider.
- Progress streaming uses one SSE connection per run; a run continues on the
  server if the tab closes, and the history page shows its final state.
- Manual baselines are documented estimates, not measurements.
