# Implementation Plan

Status: plan (Phase 0). Estimates are planning targets in engineering hours, not commitments. Actual time goes in [WORKLOG.md](WORKLOG.md).

## Phases

| Phase | Content | Estimate | Depends on |
|---|---|---|---|
| P1 MVP vertical slice | scaffold, local stack, tenancy + RLS + sandboxes, messaging ingest (real and simulated), booking invariant with simulated and injected model, app shell, simulator, AI Safety Lab | 12 h | Phase 0 approval |
| P2 Versioned recruitment | schema, functions, library, interviews, version compare, Integrity Lab | 4 h | P1 tenancy |
| P3 Client gallery | schema, `gallery-access`, public gallery, limits, confirm, downloads, ZIP, reminders, admin overview | 7 h | P1 tenancy, booking |
| P4 Dashboard and reuse | overview metrics, recent events, onboarding by config, Capability Reuse Lab | 4 h | P1, P2 |
| P5 Engineering Lab | Isolation Lab probes (`lab-probe`, `lab_runner`), browser probe, Evidence page, Architecture Explorer | 5 h | P1 to P4 |
| P6 Live model | OpenAI Structured Outputs provider, cost caps, labelling | 2 h | P1 booking |
| P7 Polish and verification | design pass, dark theme, eight widths, axe, keyboard pass, e2e journeys, mutation run | 7 h | all |
| P8 Release | hosted Supabase and Vercel, CI evidence, README, walkthrough outline | 3 h | accounts available |
| **Total** | | **44 h** | |

Recommended first send point: after P1 and P2 (16 h). Those two answer the booking and versioning questions directly; the rest can follow.

## P1 breakdown and acceptance

| Step | Work | Estimate | Accepted when |
|---|---|---|---|
| 1a | Next.js, TypeScript strict, Tailwind, shadcn/ui, Supabase local stack, scripts, CI skeleton | 1.5 h | `pnpm dev` and `supabase start` run; CI runs an empty test job |
| 1b | tenancy schema, RLS, composite FKs, `provision_sandbox`, seed, pgTAP isolation | 3 h | pgTAP isolation matrix and coverage test pass; mutation of one policy turns it red |
| 1c | `ingest_inbound`, `whatsapp-webhook` (HMAC), `demo-inbound`, routing log | 2 h | signed payload routes; unsigned refused; unknown number refused; retry dedup proven |
| 1d | booking tables, `eligible_slots`, `create_offer`, `record_rejection`, `claim_outbound`, simulated and injected providers | 3 h | all eight scenarios pass as integration tests; both concurrency orders pass |
| 1e | app shell, workspace switcher, simulator, AI Safety Lab | 2.5 h | journeys 1 to 3 work by hand at 375 and 1440px |

## Parallel workstreams and ownership

| Agent | Owns (write access) | Reads |
|---|---|---|
| Lead (main session) | `docs/`, `CLAUDE.md`, merges, WORKLOG | everything |
| Database | `supabase/migrations/`, `supabase/seed.sql`, `supabase/tests/database/` | docs |
| Backend | `supabase/functions/`, `src/capabilities/*/server/`, `src/lib/` | migrations, generated types |
| Frontend | `src/app/`, `src/components/`, `src/capabilities/*/ui/`, styles | generated types, server signatures |
| Verification | `tests/`, `scripts/mutation*`, `evidence/` | everything; reports problems, does not fix product code |

Contract first: the database agent lands the first migration and generated types before backend work starts. Frontend builds the shell and design tokens in parallel against the documented contract. The verification agent writes tests from the docs, not from the implementation, and the lead reviews real diffs and test output before accepting any agent's work.

## Critical path

1a → 1b (schema contract) → 1c → 1d → 1e → first deploy → P2.

Deploying right after P1 surfaces hosting problems (anonymous auth, Edge Function secrets, storage) while scope is still small.

## Essential vs optional

Essential: P1, P2, P3 without ZIP and reminders UI, Evidence page, README, deploy.

Optional: live model, ZIP, reminders UI, Architecture Explorer interactivity, Isolation Lab persona probes (pgTAP evidence and browser probe cover the core claim), dark theme, full eight-width matrix.

## Scope cuts if time runs short (in order)

1. Live model mode (simulated and injected modes stay; they carry the proof).
2. Architecture Explorer becomes a static diagram page.
3. ZIP download and reminders admin UI (backend stays tested).
4. Persona probes in the Isolation Lab.
5. Dark theme.
6. Viewport matrix reduced to 375, 768, 1440.

## Risks

| Risk | Impact | Mitigation |
|---|---|---|
| Full scope (44 h) exceeds the time before the evaluation window | missed window | send after P1 and P2, continue in public afterwards |
| Supabase free projects pause after a week without activity | evaluator finds a dead link | scheduled CI ping, check the link before every send |
| Anonymous sign-in abuse | cost, noise | caps, rate limits, CAPTCHA switch, 24 h TTL |
| Edge Function cold starts | slow first impression | warm-up call on the landing page, skeleton states |
| Supabase key model (publishable and secret keys vs legacy anon and service_role) | config errors | verify against current docs in 1a |
| OpenAI API and model names change | P6 rework | model name from env, verify docs at P6 |
| Next.js 16, Tailwind 4, shadcn/ui version mismatches | scaffold time | verify compatibility in 1a, pin versions |
| Photo licensing | legal | CC0 or original assets with a manifest in `assets/LICENSES.md` |
| Local disk at 91% used | stack fails to start | check free space before pulling Supabase images |

## Deployment prerequisites

See [DEPLOYMENT_PLAN.md](DEPLOYMENT_PLAN.md). In short: a GitHub repository (owner account to be decided), a free Supabase project, a Vercel login, and optionally an OpenAI key with a spending cap.
