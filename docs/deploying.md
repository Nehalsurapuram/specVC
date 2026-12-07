# Deploying

WebIntentOS is a server application (Next.js App Router with route handlers, a PostgreSQL database and streaming responses). It cannot be exported as a static site.

## Vercel with Neon (free tiers)

1. Create a Neon project and copy the pooled connection string (`postgresql://...neon.tech/...?sslmode=require`). The Vercel Neon integration can add it for you.
2. Import the repository in Vercel and set the environment variables:
   - `DATABASE_URL`: the Neon connection string.
   - `AUTH_SECRET`: 32+ random characters (`node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`). The server refuses to start in production without it.
   - Optional: `AI_PROVIDER` and the matching key (`ANTHROPIC_API_KEY`, `OPENAI_API_KEY`, `GOOGLE_GENERATIVE_AI_API_KEY` or `GROQ_API_KEY`). Without them the rule interpreter is used.
   - Optional: `DEMO_LOGIN_ENABLED=false` to hide the one-click demo sign-in.
3. Set the build command to `npm run vercel-build`. It runs the migrations in `drizzle/`, seeds an empty database, then builds.

Workflow runs stream from `app/api/workflows/[id]/run/route.ts` (`maxDuration = 60`). A run that waits for approval ends its request and resumes in a new one after the decision.

On Vercel the embedded PGlite database is disabled: without `DATABASE_URL` the server reports a clear error instead of writing to a read-only filesystem.

## Any Node.js host

```powershell
npm ci
npm run db:setup   # with DATABASE_URL set
npm run build
# Required: a production server will not sign or accept sessions without it.
$env:AUTH_SECRET = node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"
npm start
```

This applies to `npm start` on your own machine too; put `AUTH_SECRET` in `.env.local` to keep it.

Any PostgreSQL 14+ works (`DATABASE_DRIVER=postgres` uses node-postgres; Neon URLs use the Neon serverless driver). `DB_AUTO_SETUP=true` migrates and seeds on first request instead of with `db:setup`.

## Resetting demo data

On Vercel, where the database secret cannot be pulled to your machine: add `DB_RESEED_ON_BUILD=true` to the project's Production environment, redeploy once (`npx vercel deploy --prod`), then remove the variable so later deploys keep the data. The build log shows `DB_RESEED_ON_BUILD: business data replaced`. Preview builds ignore the flag.

Locally, `npm run db:reseed` replaces the synthetic business data (customers, orders, transactions, inventory, tickets, tasks, reports) and keeps users, workflows and the audit trail. `npm run db:reset` drops everything.
