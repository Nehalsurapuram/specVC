# Architecture

An objective goes through six stages. Each has one owner in the code and a test.

```mermaid
flowchart LR
  subgraph Browser
    P["⌘K palette / Studio composer"]
    D["App-action dispatcher<br/>router · filters · selection · downloads"]
  end
  subgraph Server["Next.js server (route handlers)"]
    S["1 · Screen<br/>injection heuristics"]
    I["2 · Interpret<br/>rules, or LLM → Zod schema"]
    PL["3 · Plan<br/>templates or validated proposal<br/>+ optimizer"]
    A["4 · Authorize<br/>permissions from DB"]
    E["5 · Execute (DAG engine)<br/>approvals bound to input hash<br/>idempotency · retries · verify<br/>compensation · rollback"]
    R[("Tool registry<br/>16 typed tools")]
  end
  DB[("PostgreSQL<br/>PGlite locally · Neon on Vercel<br/>append-only audit_logs")]
  LLM["LLM provider (optional)<br/>sees only the command"]
  P -- "POST /api/workflows" --> S --> I --> PL --> A --> E
  I -. "schema-checked JSON only" .-> LLM
  E --> R --> DB
  E -- "SSE: step events + typed app actions" --> D
  A -. "denied → audited, nothing runs" .-> DB
```

The model never receives database records and cannot name anything that is not a registered tool; everything right of “Interpret” is deterministic server code.

## 1. Screen and normalize — `lib/security/injection.ts`

The command is cut to 500 characters, control and bidirectional characters are removed, and heuristics flag attempts to override instructions, change roles, ask for secrets, or smuggle SQL or code. A flagged command becomes a `needs_clarification` workflow, is audited as `intent.rejected`, and is never sent to a model.

## 2. Interpret — `lib/intent/`

- `schema.ts`: `IntentSchema` (objective, module, operation, additional operations, entities, filters, limit, target status, constraints, expected output, missing information, advisory permissions and risk, clarification, confidence) and `InterpretationSchema` (intent plus an optional proposed plan). All optional values are `null`, so strict structured-output providers accept it.
- `rules.ts`: the deterministic interpreter. It understands the documented objective families and their common phrasings; anything it cannot map with confidence becomes a clarification question. Destructive requests without a record or a target status are never guessed.
- `llm.ts`: the Vercel AI SDK interpreter (`generateText` with `Output.object`). The provider comes from `AI_PROVIDER`. The system prompt lists the registered tools and their JSON input schemas, and wraps the command in `<objective>` tags as untrusted data.
- `interpret.ts`: screening, then the model, falling back to rules on any error or timeout (recorded on the workflow).

The intent's `requiredPermissions` and `riskLevel` are advisory and are never used for decisions.

## 3. Plan — `lib/planner/index.ts`

- A deterministic template per intent family produces the shortest known plan. When no template fits, the model's proposal is used only if every step names a registered tool, passes that tool's input schema, references only steps it depends on, and the graph is acyclic.
- Inputs can reference earlier outputs: `{ "$ref": "s1.needingRestock" }`, with `*` to map over arrays and `join` to make a page parameter (`lib/workflow/types.ts`).
- The optimizer removes duplicate reads and redundant navigations and reports what it changed. Steps without dependencies run in parallel.
- Risk, required permissions and confirmation come from the tool registry for the actual input (`riskFor`, `requiredPermissions`, `needsConfirmation`).

## 4. Authorize — `lib/workflow/create.ts`

The plan's permissions are compared with the user's permissions, loaded from the database. Any gap makes the workflow `denied` with the missing permissions per step, audited as `permission.denied`; nothing executes.

## 5. Execute — `lib/workflow/engine.ts`

- `runWorkflow` claims a `planned` workflow with a conditional update (two requests can never run it at once; a run left `running` by a crashed process is reclaimable after two minutes).
- Permissions are reloaded from the database at the start of the run and checked again for every step.
- Per step: resolve references → skip when there is nothing to act on → validate against the tool schema → permission check → approval (bound to a hash of the exact input, with an expiry) → preconditions → execute with a timeout → verify by re-reading the database.
- Failures are classified (`lib/workflow/errors.ts`). Transient kinds (timeout, transient, database unavailable, verification failed) retry with bounded exponential backoff and jitter; permanent kinds stop the run. Dependants are skipped and completed writes are compensated in reverse order.
- Write tools receive an idempotency key (`workflowId:stepKey:hash(input)`) so a retry or resume never applies a change twice.
- Demonstration mode injects one transient failure on the first attempt of the first data step.
- Every transition is persisted (`workflow_steps`, `execution_logs`), streamed as server-sent events (`lib/workflow/events.ts`) and audited.
- `decideConfirmation`, `cancelWorkflow`, `retryWorkflow` and `rollbackWorkflow` are the recovery operations, each owner-checked and audited.

## 6. Update the app — `lib/app-actions/schema.ts`

Tools return typed actions: `navigate` (a registered page with registered parameters only), `select`, `open`, `refresh`, `download` (only from `/api/export/...`) and `dashboard`. The engine validates them, the browser validates them again (`features/intent/run-store.ts`) and `features/intent/app-action-dispatcher.tsx` applies them with the router and the query cache. List pages read their filters from the URL, so a workflow's navigation applies filters to the real screen.

## Adding a tool

1. Create it with `defineTool` in `lib/tools/<module>.ts`: name, title, description (the model reads it), Zod input and output schemas, permissions (plus `inputPermissions` if they depend on the input), risk (plus `inputRisk`), kind (`read`, `write`, `ui`), `requiresConfirmation` and a `confirmationSummary` for sensitive writes, retry policy, timeout, `expectedResult`, optional `preconditions`, `execute`, `verify` and, for writes, `compensate`.
2. Use only parameterized Drizzle queries (`lib/queries/`). Return `effects.summary` and any app actions.
3. Add it to `lib/tools/registry.ts`. The model sees it on the next request; add a template in `lib/planner/index.ts` (and a rule in `lib/intent/rules.ts`) if it should work without a model.
4. Add a test to `tests/engine.test.ts` or `tests/intent-planner.test.ts`.

## Data

PostgreSQL through Drizzle (`lib/db/schema.ts`, migrations in `drizzle/`). Locally an embedded PGlite database; in production Neon or any PostgreSQL. Statuses are guarded by CHECK constraints, money is integer cents, and `audit_logs` is append-only through a trigger. Seed data is synthetic and generated relative to the current date, so "the last seven days" always has records.
