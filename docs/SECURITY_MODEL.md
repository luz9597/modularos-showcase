# Security Model

Status: design only (Phase 0). Every row in the invariants table must end up with a named automated test before it is described as enforced.

## Threat model

The deployed app is public and anonymous visitors are untrusted. Assume a visitor can:

- read all client code and craft any HTTP request with their own valid JWT;
- edit URLs, workspace slugs, tenant ids and request bodies;
- replay or forge webhook payloads;
- try to make the model propose forbidden slots through crafted messages;
- open many sessions to exhaust resources.

Assets to protect: other visitors' sandboxes, the reference sandbox, privileged functions, storage objects, the service role key, the OpenAI key, the WhatsApp app secret, and the integrity of audit history.

## Trust boundaries

| Boundary | Trusted side | Authentication | Never trusted from the other side |
|---|---|---|---|
| Browser → Next.js | Next.js server | Supabase session cookie (user JWT) | tenant id, workspace slug, role |
| Browser/Next.js → PostgREST | Postgres | user JWT, RLS | any tenant or sandbox id in the query |
| Browser → Edge Functions | Edge Function | user JWT (verified by the platform) | sandbox scope, scenario output, slot ids |
| Meta → `whatsapp-webhook` | Edge Function | HMAC SHA-256 with app secret | everything except `metadata.phone_number_id` after signature check |
| Visitor → `/g/[token]` | `gallery-access` | possession of a 256-bit random token | photo ids, gallery ids, limits |
| Edge Function → OpenAI | Edge Function | server-side API key | the model's output, always |

## Invariants and enforcement layers

| # | Invariant | Primary enforcement | Secondary | Planned test |
|---|---|---|---|---|
| S1 | A principal reads and writes only tenants it is a member of | RLS `using` and `with check` on every tenant table | `app.rls_coverage()` check that no public table lacks RLS | pgTAP 05 matrix, browser probe |
| S2 | No row references another tenant's row | composite FKs `(tenant_id, parent_id)` | definer functions resolve ids inside tenant | pgTAP, including as service_role |
| S3 | Visitors never touch another sandbox | S1 (sandbox = set of tenants), sandbox derived from JWT in Edge Functions | per-sandbox caps | pgTAP, Vitest integration |
| S4 | A webhook without a valid signature changes nothing | HMAC check before parsing | routing event `rejected_signature` | Vitest |
| S5 | Unknown destinations never fall back to a tenant | lookup by `(sandbox, phone_number_id)` with no default | pgTAP on `ingest_inbound` | pgTAP, Vitest |
| S6 | A provider retry is processed once | `unique (channel_id, provider_message_id)`, `unique (trigger_message_id)` | | pgTAP, Vitest concurrent retry |
| S7 | A rejected slot is never offered again in the same request | `create_offer` checks + `booking_offers` insert trigger | candidate filtering before the model | pgTAP, Vitest adversarial suite |
| S8 | Nothing proposing a rejected slot is submitted after the rejection commits | `claim_outbound` and `record_rejection` lock the same row | `after_submission` flag for the in-flight case | concurrency test with two connections |
| S9 | Model output never becomes outbound text | server templates only | `ai_decisions` stores raw output for audit | Vitest |
| S10 | Historical interview questions never change | immutable `question_versions`, immutable `interview_questions` | | pgTAP, Playwright compare |
| S11 | Gallery limits and expiry hold regardless of client | trigger with gallery row lock | UI disables controls | pgTAP, Vitest parallel selects |
| S12 | Audit and decision history cannot be rewritten | append-only triggers | no update/delete grants | pgTAP |

## Privileged paths

- **Service role** exists only as an Edge Function secret. It bypasses RLS, so every function using it scopes by a sandbox derived from the verified JWT or by a verified token, and composite FKs plus triggers still bind it.
- **SECURITY DEFINER functions** set `search_path = ''`, check membership or token scope as their first statement, and have `execute` revoked from `public` and `anon` except the gallery token functions.
- **lab_runner** can only become `authenticated`. Probes are a fixed list. Every probe runs inside a transaction that is rolled back.
  Residual risk: a leaked `lab_runner` password lets its holder set any claims after becoming `authenticated`, which is impersonation of any user. Mitigations: the password exists only in function secrets, the role has a 3 s statement timeout, and `lab-probe` accepts only personas and businesses returned by `lab_personas()` for the caller's own JWT.
- **Next.js on Vercel** holds no privileged key. A compromised Vercel environment exposes only the publishable key.

## Demo controls

- Anonymous sign-in with platform rate limits. CAPTCHA (Turnstile or hCaptcha through Supabase Auth) is an option if abuse appears.
- Per sandbox: 24 h TTL, at most 500 inbound messages, 3 onboarded businesses, 20 live AI calls per day. Recruitment per business: 60 writes a minute, at most 60 questions, 400 question versions and 100 interviews. Global: at most 300 active sandboxes. Exceeding a cap raises `MO010` and the UI explains it.
- Fixed-window rate limits in `private.rate_limits`, checked inside the SQL functions the Edge Functions call.
- Live model calls are off by default in the public deployment and are clearly labelled when on.

## Input validation and errors

- zod schemas at every Edge Function and server action boundary; SQL `check` constraints for enums, ranges and jsonb shape.
- Errors returned to clients carry a stable code and a safe message. Stack traces, SQL text and secrets never leave the server.

## Secrets

- Local: `.env.local` and `supabase/functions/.env`, both ignored by git. `.env.example` lists names only.
- Hosted: Vercel environment variables (public values only) and Supabase Edge Function secrets.
- CI uses the local Supabase stack, so it needs no hosted secrets.

## Known limits (stated, not hidden)

- The table owner (`postgres`) can alter tables and disable triggers, and is the one role allowed to delete history (so that purging a sandbox works, see D019). The guarantees hold for every application role, not for a database administrator.
- Unsigned webhook refusals are recorded at most 60 a minute; beyond that the request is still refused but not logged.
- A message already handed to WhatsApp cannot be recalled (see the S8 boundary in [ARCHITECTURE.md](ARCHITECTURE.md)).
- A browser cannot confirm that a download was saved to disk. The gallery records what the server can know.
- Anonymous demo sessions are rate limited, not proof against a determined distributed attacker.
