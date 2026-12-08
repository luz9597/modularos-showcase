# ModularOS Engineering Showcase

Independent showcase of a multi-tenant, AI-assisted business platform. Read `docs/` before changing anything; `docs/DATABASE_DESIGN.md` is the contract.

## Hard rules

- Postgres owns every invariant. Never move a guarantee into TypeScript only.
- Next.js uses the publishable key and the user's JWT only. No service role or secret key in `src/` or on Vercel.
- Never add a default tenant, a tenant fallback, or business-name conditionals in application code.
- The real webhook keeps signature verification with no bypass. Simulation goes through `demo-inbound` only.
- The model never writes customer-facing text. Outbound text comes from server templates.
- Do not copy or open code, data or documents from any client project (including other folders under `~/luz_projects`).
- Never fabricate test results, timings, deployment status or metrics. UI shows the source of every result.
- No remote pushes, deployments or paid resources without explicit approval.

## Ownership when working with parallel agents

See `docs/IMPLEMENTATION_PLAN.md`. One owner per path; verification agents report, they do not fix product code.

## Commands

```
npx supabase@3.5.0 start --network-id modularos_net            # local stack (ports 245xx)
npx supabase@3.5.0 functions serve --network-id modularos_net  # Edge Functions
pnpm dev                     # Next.js
pnpm test:db                 # pgTAP
pnpm test:unit               # Vitest unit
pnpm test:integration        # Vitest against the local stack
pnpm exec playwright test    # e2e (E2E_PORT to change the port)
pnpm test:mutation [names]   # every guard must turn the suite red; resets the DB
pnpm evidence                # all suites, writes evidence/latest.json; resets the DB
```

After a DB reset run `scripts/upload-demo-assets.sh`. The lab_runner password comes from `supabase/functions/.env` via `scripts/set-lab-runner-password.sh` (the integration runner calls it).

## Conventions

- TypeScript strict. zod at every boundary.
- SQL: `search_path = ''` in definer functions, custom SQLSTATE codes `MO0xx`, composite FKs on `(tenant_id, id)`.
- Commits: small, message says what and why. No AI attribution lines.
- Log real working time in `docs/WORKLOG.md` with start and end timestamps.
