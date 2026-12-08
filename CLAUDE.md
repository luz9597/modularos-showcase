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

## Commands (planned, not yet available)

```
pnpm dev                 # Next.js
pnpm supabase start      # local stack (Docker)
pnpm test                # pgTAP, Vitest, Playwright
pnpm test:mutation       # every guard must turn the suite red
```

## Conventions

- TypeScript strict. zod at every boundary.
- SQL: `search_path = ''` in definer functions, custom SQLSTATE codes `MO0xx`, composite FKs on `(tenant_id, id)`.
- Commits: small, message says what and why. No AI attribution lines.
- Log real working time in `docs/WORKLOG.md` with start and end timestamps.
