# CLAUDE.md

Classpot: class booking and payments platform for independent gyms in Spain, sold on being simple and cheap.
Many gyms share one system. One part-time developer builds it with Claude.

## Source of truth

- `CONTRACT.md`: what we are building, what we are not, and why. Read it before any work.
- `PLAN.md`: the steps, in order, with the tests that gate each one.

If a request conflicts with the contract, say so and ask. If a decision changes, update the contract in the same branch.

## Workflow

1. Explain the step first: what, why, how, and what the tests will check.
2. Work on one branch per step, named as in `PLAN.md`.
3. Push to `main` only when the step's gated tests and all earlier tests pass.
4. Wait for the user's explicit approval before starting the next step.

Tick off the checks in `PLAN.md` as they pass. Never weaken or skip a test to make a step pass.

## Stack

Next.js, TypeScript, Supabase (Postgres and login), Stripe Connect, Vercel. Everything runs in EU regions.

Tools: pnpm, next-intl for translations, Vitest for unit tests, Playwright for browser tests, and the Supabase CLI (needs Docker) for a local database.

- `src/core`: business rules, with no imports from Next.js or React
- `src/app/api/v1`: the versioned API. Callers send a Supabase access token, and cookies are ignored
- `src/messages`: all text, in `es.json` and `en.json`
- `supabase/migrations`: database changes

## Commands

| Task | Command |
|---|---|
| Install | `pnpm install` |
| Local database | `pnpm db:start`, then copy `.env.example` to `.env.local` and fill in the key it prints |
| Run locally | `pnpm dev` |
| Types, lint and unit tests | `pnpm check` |
| Database tests | `pnpm test:db` (database must be running) |
| Browser tests | `pnpm build && pnpm test:e2e` (database must be running) |
| Database changes | `pnpm supabase migration new <name>`, then `pnpm db:reset` (erases local data) and `pnpm db:types` |

Live services: the Supabase project `classpot` (`yesjoolzeecqujzfzjjr`, Frankfurt) and the Vercel project linked to this repository.
Vercel deploys `main` to production and every other branch as a preview. Check either one at `/api/v1/health`.

The local database catches all email at http://127.0.0.1:54324, including sign-in codes. To make someone the platform owner, add their user ID to `platform_owners`.

Apply a step's migration to the live database just before merging, and only with the user's approval. The user runs it in Supabase's SQL editor, as one transaction that also adds the file's version, name and text to `supabase_migrations.schema_migrations`. Don't change the file after that.

## Code rules

- Booking, credit and payment rules live in the core module, never in screens. Native apps will reuse them through the API.
- Every table with gym data has a gym ID and database access rules, plus a test proving other gyms can't reach it.
- Tables are closed until a migration grants access. People only read tables; every change goes through a database function that checks the caller.
- Check capacity and credits inside a single database transaction with locking.
- Credit changes are new ledger entries. Never edit or delete one.
- Stripe events are the truth about payments, and handling the same event twice must be harmless.
- Store times in UTC with the gym's time zone. Never assume mainland Spain.
- All text goes in translation files, in Spanish and English.
- Never call a payment confirmation an invoice ("factura"). See the Verifactu section in `CONTRACT.md`.
- Never store card details, health information or data about under-18s.
- Keep secrets out of the repository, and use Stripe's test mode until step 18.

## Testing

Be strict on booking, waitlist, credits, payments and data separation, including simultaneous requests.
Keep it light on ordinary screens: one browser test per key flow is enough.
