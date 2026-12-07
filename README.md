# WebIntentOS: intent-based web navigation

**Stop navigating. Start accomplishing.** WebIntentOS turns a business objective written in plain language ("Identify products with low inventory and create restocking tasks") into a validated, permission-checked workflow. The workflow runs registered tools against real database records, asks before sensitive changes, verifies each result, recovers from failures, updates the real application screens (navigation, filters, selections, downloads) and records everything in an append-only audit trail.

It is not a chatbot overlay: the model (when one is configured) only produces a schema-checked interpretation. Planning, permissions, execution and verification are deterministic server code.

All business data is synthetic. No real payments are executed.

**Live demo:** https://webintentos-beige.vercel.app (one-click Admin, Manager and Viewer sign-in). Demo script and measured results: [HACKATHON_DEMO.md](./HACKATHON_DEMO.md).

## Quick start (Windows PowerShell, macOS or Linux)

Requires Node.js 20.19 or newer and npm. No Docker, no WSL, no database server, no API key.

```powershell
npm install
Copy-Item .env.example .env.local   # macOS/Linux: cp .env.example .env.local
npm run dev
```

Open http://localhost:3000, choose **Launch app**, and sign in with one of the demo buttons (Admin, Manager, Viewer). On first use an embedded PostgreSQL database (PGlite, in `.data/pglite`) is created, migrated and seeded.

Seeded accounts can also sign in with a password: `admin@webintentos.example`, `manager@webintentos.example`, `viewer@webintentos.example`, password `WebIntentOS!2026` (or `DEMO_USER_PASSWORD`).

| Command | What it does |
|---|---|
| `npm run dev` | Development server |
| `npm run build` / `npm start` | Production build and server (`npm start` needs `AUTH_SECRET`, see [docs/deploying.md](docs/deploying.md)) |
| `npm run lint` / `npm run typecheck` | ESLint, TypeScript |
| `npm test` | Vitest: planner, engine scenarios, permissions, recovery (in-memory PGlite) |
| `npm run db:setup` | Migrate and seed the database in `DATABASE_URL` (or the embedded one) |
| `npm run db:reseed` | Replace business data with a fresh synthetic set (keeps users) |
| `npm run db:reset` | Drop everything and set up again |
| `npm run db:generate` | Generate a migration after editing `lib/db/schema.ts` |

## Using it

1. **Intent Studio** (`/studio`): type an objective or pick a suggestion. You see the interpretation (module, operation, filters, entities, expected output, risk from the tool registry), the permissions the server checks for your role, and the plan as a live graph (React Flow) whose nodes move through Pending, Validating, Running, Retrying, Awaiting approval, Completed, Failed or Skipped.
2. Steps that change data stop for **explicit approval**, showing exactly what will change. Approve, reject, or cancel the run.
3. As steps finish, the app **updates itself**: it opens the right page with the right filters, selects the records the workflow found, opens a record, refreshes data or downloads a CSV. A run dock follows you around the app.
4. Failures show the cause and recovery options: retry from the failed step, roll back completed changes, or run again.
5. **Execution History** and **Audit Logs** keep every run, step, decision and denial.

Example objectives that work without any AI key:

- Find all failed transactions from the last seven days.
- Compare the three highest-selling products.
- Identify products with low inventory and create restocking tasks.
- Find customers with unresolved support tickets.
- Generate a monthly sales report.
- Investigate failed orders and explain their causes.
- Show pending orders and export them as CSV.
- Cancel order SO-10042 (needs approval; denied for Viewers).

### The five demonstration scenarios

| # | Scenario | How to see it |
|---|---|---|
| 1 | Navigate to failed transactions from the last 7 days with filters applied | Any role: run the first example. The Transactions page opens with `status=failed` and the date range set. |
| 2 | Low stock → approval → restock tasks → verification | Manager or Admin: run the restocking example, approve. Tasks are created, re-read and verified; Inventory opens on the Tasks tab. Roll back from the Studio to cancel them. |
| 3 | Viewer tries to modify an order | Sign in as Viewer and run "Cancel order SO-…". The plan is denied on the server before anything runs; the denial is in Audit Logs. |
| 4 | Simulated transient failure → retry → verification → continue | Turn on "Demo: inject one transient failure" and run any data objective. The first data step fails once, retries with backoff, verifies and the run continues. |
| 5 | Monthly sales report and CSV export | Manager or Admin: "Generate a monthly sales report and export it as CSV". The report is saved and opened; the month's orders download as CSV. |

These five are also automated in `tests/engine.test.ts`.

## How it works

```
command ─▶ screen (injection heuristics, normalization)
        ─▶ interpret  (rule interpreter, or LLM via Vercel AI SDK → Zod-validated InterpretationSchema)
        ─▶ plan       (deterministic templates, or the model's proposal validated against the tool registry)
        ─▶ authorize  (every step's permissions checked on the server; denial is audited, nothing runs)
        ─▶ execute    (DAG scheduler: parallel ready steps, timeouts, retries with backoff, approvals, verification)
        ─▶ app actions (typed, validated: navigate / select / open / refresh / download / dashboard)
        ─▶ audit      (append-only, enforced by a database trigger)
```

| Area | Where |
|---|---|
| Intent schema, rule interpreter, LLM interpreter | `lib/intent/` |
| Prompt-injection screening | `lib/security/injection.ts` |
| Planner (templates, validation, optimizer, permission pre-check) | `lib/planner/` |
| Tool registry (16 tools with schemas, permissions, risk, preconditions, verify, retry, compensation) | `lib/tools/` |
| Execution engine, errors and retry policy, events, plan types | `lib/workflow/` |
| Typed application actions | `lib/app-actions/schema.ts`, `features/intent/app-action-dispatcher.tsx` |
| Auth (signed cookie sessions, roles, permissions from the database) | `lib/auth/`, `proxy.ts` |
| API routes | `app/api/` (`workflows`, `data`, `export`, `search`, `badges`, `auth`, `roles`) |
| Database schema, migrations, seed | `lib/db/`, `drizzle/` |
| Screens | `app/(shell)/`, `features/` |

More detail: [IMPLEMENTATION_PLAN.md](./IMPLEMENTATION_PLAN.md) and [docs/](./docs/README.md).

## Security model

- User commands and database content are untrusted data. Commands are normalized and screened; flagged commands are refused and audited, never sent to the model. Database records are never sent to the model.
- The model cannot run SQL or code. It can only return data matching a Zod schema; every proposed step must name a registered tool and pass that tool's input schema. Tools use parameterized Drizzle queries.
- Permissions are loaded from the database on every request and checked on the server: when the plan is built, again right before each step runs, and by every API route. The sidebar hides links a role cannot use, but that is convenience, not enforcement.
- Destructive, financially sensitive or irreversible steps (cancelling or failing an order, closing a ticket, creating purchasing tasks) require explicit approval bound to the exact input, with an expiry.
- Workflows are private to their owner (unless the role has `workflows:read_all`). Mutations are same-origin checked; sign-in is rate limited; sessions are HttpOnly, SameSite=Lax, signed JWT cookies.
- API keys stay on the server (`.env.local`, never `NEXT_PUBLIC_`). CSV exports guard against formula injection.
- The audit log is append-only at the database level and redacts sensitive fields.

| Role | Can |
|---|---|
| Admin | Everything, including users, roles and the full audit trail |
| Manager | Read all modules; update orders and tickets; create restock tasks; generate reports; export CSV |
| Viewer | Read data and dashboards; run read-only workflows |

## Configuration

Everything is optional for local use. See [.env.example](./.env.example).

- **AI provider**: `AI_PROVIDER=none` (default) uses the built-in rule interpreter. Set `anthropic`, `openai`, `google`, `groq` or `openai-compatible` (Ollama, LM Studio, OpenRouter) with the matching key; `AI_MODEL` overrides the default model. If the call fails or times out (`AI_TIMEOUT_MS`), the rule interpreter is used and the Studio says so.
- **Database**: leave `DATABASE_URL` empty for the embedded database. For production use Neon (free tier) or any PostgreSQL.
- **Auth**: set `AUTH_SECRET` (32+ characters) in production. `DEMO_LOGIN_ENABLED=false` hides the one-click demo buttons.
- **Sign in with Google** (optional): set `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` and the sign-in page shows **Continue with Google** (OpenID Connect with PKCE; the ID token's signature, issuer, audience, nonce and verified email are checked on the server). Existing users keep their role; new addresses become Viewers, or are refused with `GOOGLE_NEW_USER_ROLE=none`. Setup: [docs/deploying.md](./docs/deploying.md#sign-in-with-google-optional).

## Deploying to Vercel

1. Create a Neon database (or use the Vercel Neon integration) and copy its connection string.
2. Import the repository in Vercel. Set `DATABASE_URL`, `AUTH_SECRET` and, optionally, `AI_PROVIDER` with a key.
3. Set the build command to `npm run vercel-build` (migrates and seeds, then builds).

Workflow runs stream over server-sent events from a route with `maxDuration = 60`. Details in [docs/deploying.md](./docs/deploying.md).

## Metrics

The Overview and Workflows pages compute workflow metrics (runs, completion rate, durations, retries recovered, denials) only from rows in the `workflows` and `workflow_steps` tables. Before any run they show empty states. No performance numbers are hard-coded. The **Workflows → Efficiency** tab compares measured runs with the per-objective manual estimates in `lib/metrics/baselines.ts`, which are labelled as estimates.

Follow-ups such as “Export them as CSV” or “Cancel the first one” are resolved against your previous run on the server (`lib/intent/follow-up.ts`) and shown before anything runs.

## Measured impact (benchmark)

`npm run benchmark` measures, rather than estimates, manual navigation against intent execution, on a running server (`BENCH_BASE`, default `http://localhost:3000`):

1. **In a real browser** (headless Chrome or Edge through the DevTools protocol, `scripts/benchmark/browser.mjs`), each task is completed three ways: by hand through the sidebar and filters, by typing the objective in the Studio, and through the global **⌘K / Ctrl+K palette**. Every click, typed field and key press is counted; the time runs until the end state is verified in the page (URL filters and rows, or the CSV download request). Runs are repeated in rotated order after a warm-up.
2. **Through the API**, ten scenarios (reads, reports with CSV, an injected failure with recovery, approve then roll back, viewer denial, prompt injection, ambiguity) record planning and execution latency, retries and outcome.
3. **Under concurrency**, workflows from three users start at once.

Results are written to `docs/benchmarks/results.json` and [docs/benchmarks/REPORT.md](./docs/benchmarks/REPORT.md), and the **Impact** page (`/impact`) renders that file. The report says where intent does *not* help: a task that is already one click away by hand needs more interactions through the Studio.

## Operations

- `GET /api/health` checks the database (`select 1`, with latency) and reports the interpreter in use; 200 when healthy, 503 otherwise, never cached.
- Server logs are one JSON object per line (`lib/observability/log.ts`), redacted with the same rules as the audit trail. Every API response carries an `x-request-id` (the Vercel request id when present) that also appears in its `http.request` log line.
- Rate limits: 30 objectives per minute per user; sign-in 8 attempts per 10 minutes per address and email, plus 20 per 10 minutes per account regardless of the forwarded address. Counters live in the database (`rate_limits`, keys stored as SHA-256 hashes) and are updated with one atomic upsert, so every server instance shares them.
- User administration locks the active administrators in a transaction before a role or status change, so two administrators demoting each other at once cannot leave none. While one-click demo sign-in is on, the three demo accounts cannot be changed, so a visitor signed in as the demo Admin cannot break the demo for the next one.
- Workflow state changes (run, approve, reject, cancel, retry, roll back) are claimed with conditional updates, so two requests can never both act on the same workflow.

## Testing

```bash
npm test            # vitest against an in-memory PostgreSQL (PGlite) per file
npm run typecheck
npm run lint
```

| Suite | Covers |
|---|---|
| `engine.test.ts` | The five demonstration scenarios end to end, approvals, retries, compensation, rollback |
| `intent-planner.test.ts`, `follow-up-efficiency.test.ts` | Rule interpretation, planning templates, the optimizer, follow-ups |
| `llm-pipeline.test.ts` | The model path with a scripted model (`ai/test`): unregistered tools and invalid inputs discarded, permissions and approvals still enforced whatever the model claims, invalid output and timeouts fall back to rules, flagged commands never reach the model |
| `security.test.ts`, `hardening.test.ts` | Injection screening, permission enforcement, redirect safety, approval escalation through references, approval expiry on retry, export URLs, sign-in throttling |
| `concurrency.test.ts` | Double run, double approval, approve vs reject, approve vs cancel, double rollback, rollback vs retry, parallel workflows across roles |
| `queries.test.ts` | Aggregate counts in list queries |
| `users-and-limits.test.ts` | The shared rate limiter (concurrent hits counted once, windows, hashed keys), the last-administrator race, demo-account protection |
| `google-sign-in.test.ts` | Google sign-in: PKCE and state, ID token signature/issuer/audience/nonce/verified-email checks, forged and replayed answers refused, account matching, Viewer sign-up once under concurrency, disabled and unknown accounts |

`npm run a11y` (with the app running) checks every screen in light and dark themes with axe-core against WCAG 2.2 A/AA rules and exits non-zero on any violation. `npm run benchmark` is described above. `npm run demo-check` runs the five demonstration scenarios against a running app (`DEMO_BASE`, default `http://localhost:3000`) and verifies each effect.

## Known limits

- **No live model was exercised in this repository's tests or benchmark.** The model path is tested with a scripted model; with `AI_PROVIDER=none` the rule interpreter handles the documented objective families and their variations, and anything else asks for clarification. A configured model widens the phrasing understood, not the operations: those are the registered tools.
- Runs execute inside the streaming request. Closing the tab pauses a run (it can be resumed); a crashed process's run can be reclaimed after two minutes.
- One-click demo sign-in (including Admin) is on unless `DEMO_LOGIN_ENABLED=false`. That is deliberate for judging; the demo accounts are protected from changes, but anyone with the link can use the demo Admin's other powers on synthetic data. Turn it off for anything beyond a demo.
- The accessibility check covers each screen's default state; dialogs, menus and sheets were checked by hand only through the existing keyboard and label patterns.

## What is original and what is not

- **Third-party:** the Chronicle dashboard template by ShadcnStore (layout, Dashboard Kit in `kit/`, design system, shadcn/ui components) and the npm dependencies in `package.json` (Next.js, React, Tailwind CSS, Drizzle ORM, PGlite, Vercel AI SDK, Zod, TanStack Query, nuqs, Recharts and others), each under its own license.
- **Original to WebIntentOS:** the intent pipeline (`lib/intent/`, `lib/security/`, `lib/planner/`), the tool registry (`lib/tools/`), the execution engine and recovery operations (`lib/workflow/`), typed app actions and their dispatcher, the business schema and synthetic seed, auth and permissions, the Studio, palette, workflow graph and Impact page (`features/intent/`, `features/impact/`), the 3D landing page, the benchmark harness and the tests.

## AI assistance

Parts of this project's code, tests and documentation were written with the help of an AI coding assistant (Claude). The team reviewed the changes; the behaviour claimed here is backed by the tests and the benchmark above.

## Credits and license

Built on the [Chronicle dashboard template](https://github.com/shadcnstore/shadcn-dashboard-landing-template) by [ShadcnStore](https://shadcnstore.com), including its Dashboard Kit (`kit/`), design system and shadcn/ui components. MIT licensed; see [LICENSE](./LICENSE). The original license and attribution are preserved.
