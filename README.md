# ModularOS Engineering Showcase

One platform, three synthetic businesses, shared capabilities configured per business, and guarantees you can check yourself.

**Status: planning complete, implementation not started.** Nothing below is built yet. This README will be rewritten for evaluators when the first slice is deployed.

## What it will demonstrate

| Guarantee | Enforced by |
|---|---|
| Each business and each visitor sees only its own data | Postgres RLS by membership, composite foreign keys |
| Inbound WhatsApp messages reach the right business or no business | lookup by `phone_number_id`, no default tenant, HMAC on the real webhook |
| A retried webhook is processed once | unique provider message ids |
| A rejected appointment slot is never proposed again in the same request | candidate filtering, a validating SQL function, an insert trigger, a locked outbox claim |
| Old interviews keep the exact questions they were asked | immutable question versions |
| Gallery selection limits and 7-day expiry hold whatever the client sends | triggers with row locks, token-scoped functions |
| A new business is onboarded by configuration only | capability catalog plus per-tenant config |

## Documents

- [Product spec](docs/PRODUCT_SPEC.md)
- [Architecture](docs/ARCHITECTURE.md)
- [Database design](docs/DATABASE_DESIGN.md)
- [Security model](docs/SECURITY_MODEL.md)
- [Design system](docs/DESIGN_SYSTEM.md)
- [Implementation plan](docs/IMPLEMENTATION_PLAN.md)
- [Test strategy](docs/TEST_STRATEGY.md)
- [Deployment plan](docs/DEPLOYMENT_PLAN.md)
- [Decisions](docs/DECISIONS.md)
- [Work log](docs/WORKLOG.md)

## Stack

Next.js (App Router), React, TypeScript strict, Tailwind CSS, shadcn/ui, Supabase (Postgres, Auth, Storage, Edge Functions on Deno), OpenAI Structured Outputs, pgTAP, Vitest, Playwright, Vercel.

## Not in scope

Real WhatsApp numbers, real customer data, payments, outbound email or SMS, and any claim about another product's code or security.
