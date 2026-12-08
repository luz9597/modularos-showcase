# Test Strategy

Status: plan (Phase 0). No tests exist yet.

## Principles

- A guarantee is claimed only when a test enforces it.
- Every guard test is seen failing at least once: a mutation script disables each guard in turn and expects the suite to go red.
- Tests run against the real local Supabase stack, not mocks of Postgres.

## Layers

| Layer | Tool | Scope | Location |
|---|---|---|---|
| Database | pgTAP | RLS matrix, composite FKs, append-only, booking invariant, version immutability, gallery limits, `rls_coverage` | `supabase/tests/database/` |
| Shared logic | Vitest | webhook signature, payload schemas, booking guard and templates, config schemas | `tests/unit/` |
| Integration | Vitest | Edge Functions over HTTP against local stack: routing, dedup, retries, adversarial scenarios, gallery token flow | `tests/integration/` |
| Concurrency | Vitest + `pg` | rejection vs outbound claim in both orders, parallel gallery selects at the limit, concurrent duplicate webhooks | `tests/integration/concurrency/` |
| End to end | Playwright | the eight journeys in PRODUCT_SPEC | `tests/e2e/` |
| Responsive and a11y | Playwright + axe-core | eight widths, overflow, WCAG 2.2 AA rules | `tests/e2e/responsive/` |
| Guard check | shell | name-conditional ban (`Aurora`, `Forma`, `Meridian` outside seed and tests) | `scripts/check-no-tenant-conditionals.sh` |

## Required database tests

1. Every table in `public` has RLS enabled and at least one policy.
2. For each tenant table: a member of tenant A gets zero rows from tenant B, cannot insert with B's tenant id, cannot update B's rows.
3. As `service_role`: composite FKs still refuse cross-tenant references.
4. `ingest_inbound`: unknown number refused, no default tenant, duplicate id refused once and logged.
5. Booking: offer after rejection refused (`MO003`), direct insert into `booking_offers` refused by trigger, stale version refused (`MO005`), foreign and invented codes refused, booked slot refused (`MO004`).
6. Recruitment: `question_versions` and `interview_questions` cannot be updated or deleted; publishing v2 leaves existing interview rows byte-identical.
7. Gallery: limit, expiry and confirmation enforced; reminders idempotent.
8. Append-only tables refuse update, delete and truncate.

## Concurrency tests (deterministic)

Two connections, ordering controlled by holding a lock on the booking request row:

- Claim first: connection A claims the outbound message and holds the transaction; B's `record_rejection` waits; A commits; B commits with `after_submission = true`.
- Rejection first: B holds; A's claim waits; B commits; A sees the rejection and cancels.

## Adversarial AI suite

One test per AI Safety Lab scenario, using the injected-output provider, asserting the decision row, the validation results and that no forbidden offer or outbound message exists. The same suite drives the Lab UI, so the Lab and the tests cannot drift apart.

## Evidence pipeline

`pnpm evidence` (locally, and in CI once it exists) writes `evidence/latest.json`: commit SHA, dirty flag, run URL in CI, timestamps, environment, and per-suite and per-file totals parsed from TAP and JSON reporters (D029). The Evidence page reads it and labels it "Recorded local run" or "Recorded CI run". Nothing in the UI is marked passed without a report or a live run behind it.

## Commands (planned)

```
pnpm test:db         # pgTAP through psql against local stack (scripts/test-db.sh)
pnpm test:unit
pnpm test:integration
pnpm test:e2e
pnpm test:mutation   # disables each guard, expects red
pnpm test            # all of the above
```
