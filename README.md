# ModularOS Engineering Showcase

One platform, three synthetic businesses, shared capabilities configured per business, and guarantees you can check yourself.

**Live demo:** https://modularos-showcase.vercel.app (no account needed; "Start demo" creates a private sandbox that is deleted after 24 hours). The booking assistant runs on the simulated model there; the live model is wired but not configured.

Every number about tests in this repository comes from a recorded run in [`evidence/latest.json`](evidence/latest.json), which also names the commit it ran on, or from a CI run linked from the Actions tab.

## What it demonstrates

| Guarantee | Enforced by | Where to see it |
|---|---|---|
| Each business and each visitor sees only its own data | RLS by membership, composite foreign keys, SELECT-only grants, membership checks in API functions | Isolation Lab: live probes as a staff persona, rolled back |
| Inbound WhatsApp messages reach the right business or no business | lookup by `phone_number_id` only, no default tenant, HMAC on the real webhook | Messages: simulator with a routing trace |
| A retried webhook is processed once | unique provider message ids | Messages: "Resend same message id" |
| A rejected appointment slot is never proposed again in the same request | candidate filtering, a validating SQL function, an insert trigger, a locked outbox claim | AI Safety Lab: eight adversarial scenarios |
| The model never writes customer-facing text | server templates; the model returns an intent and a slot code only | AI Safety Lab and the simulator trace |
| Old interviews keep the exact questions they were asked | immutable question versions bound at interview start | Integrity Lab: publish, start, compare, verify |
| Gallery selection limits and expiry hold whatever the client sends | triggers with row locks, token-scoped functions, hashed tokens | Public gallery `/g/<token>` |
| A new business is onboarded by configuration only | one creation path for seeded and added businesses, config fingerprints | Reuse Lab |

Each lab shows where its result came from: **Run now** (ran in your session), **Recorded local run** or **Recorded CI run** (with commit and date), or **Explanation**. Model output is labelled **Simulated model**, **Injected output** or **Live model** with its name.

## The three businesses

Synthetic, created fresh for every visitor in a private sandbox that expires after 24 hours:

- **Aurora Residences**: building management, maintenance visit booking.
- **Forma Studio**: photography, session booking and client photo galleries.
- **Meridian Talent**: recruitment, interview booking and versioned interview questions.

No code branches on which business it is; they differ only in configuration.

## Run it locally

Requirements: Node 22 or later with pnpm, Docker, and `psql`.

```sh
pnpm install
npx supabase@3.5.0 start             # local Postgres, Auth, Storage, Edge runtime
npx supabase@3.5.0 status -o env     # values for the next step
```

1. Copy `.env.example` to `.env.local` and set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`.
2. Create `supabase/functions/.env` with `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `PUBLIC_SUPABASE_URL` (the API URL), `LAB_RUNNER_PASSWORD` (any long random string) and `LAB_DB_URL=postgresql://lab_runner:<that password>@db:5432/postgres`. Optional: `LIVE_AI_ENABLED=true`, `OPENAI_API_KEY`, `OPENAI_MODEL`.
3. Then:

```sh
scripts/set-lab-runner-password.sh   # sets the lab_runner password from functions/.env
scripts/upload-demo-assets.sh        # demo photos into the private bucket
npx supabase@3.5.0 functions serve   # in its own terminal
pnpm dev                             # http://localhost:3000, then "Start demo"
```

If Docker reports that its address pools are exhausted, create a network yourself and pass `--network-id <name>` to `start` and `functions serve`.

## Verify it

```sh
pnpm test:db                # pgTAP: RLS, routing, booking invariant, versions, gallery, limits, lab role
pnpm test:unit              # Vitest
pnpm test:integration       # Vitest against the running stack: Edge Functions, concurrency, lab probes
pnpm exec playwright test   # journeys at 375 and 1440 px, with axe (WCAG 2.2 AA) and overflow checks
pnpm test:mutation          # disables each guard in turn; every one must turn the database suite red
pnpm evidence               # runs all of the above and writes evidence/latest.json
```

`test:mutation` and `evidence` reset the local database.

## Documents

- [Product spec](docs/PRODUCT_SPEC.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Database design](docs/DATABASE_DESIGN.md)
- [Security model](docs/SECURITY_MODEL.md), including its residual risks
- [Design system](docs/DESIGN_SYSTEM.md)
- [Implementation plan](docs/IMPLEMENTATION_PLAN.md)
- [Test strategy](docs/TEST_STRATEGY.md)
- [Deployment plan](docs/DEPLOYMENT_PLAN.md)
- [Decisions](docs/DECISIONS.md), including the bugs the tests caught and how they were fixed

## Stack

Next.js 16 (App Router), React, TypeScript strict, Tailwind CSS, shadcn/ui, Supabase (Postgres 17, Auth, Storage, Edge Functions on Deno), OpenAI Structured Outputs (optional), pgTAP, Vitest, Playwright.

## Not in scope

Real WhatsApp numbers, real customer data, payments, outbound email or SMS, and any claim about another product's code or security.
