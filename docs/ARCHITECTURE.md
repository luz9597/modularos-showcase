# Architecture

Status: design only (Phase 0). Nothing here is implemented yet.

## 1. Shape

A modular monolith with three runtimes and one source of truth.

```
Browser ──(publishable key + user JWT)──► Next.js on Vercel (UI, SSR, server actions)
   │                                          │
   │                                          ▼
   │                                   Supabase PostgREST / RPC  ──►  Postgres (RLS, constraints, triggers)
   │                                          ▲
   └──(user JWT)──► Supabase Edge Functions (Deno) ─┘   privileged work, webhooks, AI, storage signing
Meta (WhatsApp Cloud API) ──(HMAC signed)──► Edge Function whatsapp-webhook
```

Rules that shape everything else:

1. **Postgres owns every invariant.** Tenant isolation, the booking rejection rule, question version immutability and gallery limits are enforced by RLS, constraints and triggers. TypeScript validates input and shapes responses, but no guarantee depends on it alone.
2. **Vercel holds no privileged key.** Next.js only ever uses the publishable key plus the signed-in user's JWT. Anything that needs elevated rights (webhooks, storage signing, AI calls, lab probes) runs in an Edge Function.
3. **One code path per capability.** The real webhook and the simulator call the same ingestion core. The live model and the simulated model feed the same validator.

## 2. Capability boundaries

| Capability | Owns tables | Server entry points | UI |
|---|---|---|---|
| tenancy | sandboxes, tenants, principals, memberships, capabilities, tenant_capabilities | `provision_sandbox`, `onboard_tenant`, `reset_sandbox` (SQL) | workspace switcher, settings, onboarding |
| messaging | channels, contacts, conversations, messages, routing_events | `whatsapp-webhook`, `demo-inbound` (Edge), `ingest_inbound` (SQL) | inbox, simulator |
| booking | slots, booking_requests, booking_rejections, booking_offers, appointments, ai_decisions, outbound_messages | `booking-turn` (Edge, shared module), `record_rejection`, `create_offer`, `claim_outbound` (SQL) | bookings, AI Safety Lab |
| recruitment | questions, question_versions, interview_templates, template_items, candidates, interviews, interview_questions, interview_answers | `publish_question_version`, `start_interview`, `complete_interview` (SQL) | library, interviews, version compare |
| gallery | packages, galleries, gallery_photos, gallery_selections, gallery_download_events, gallery_reminders | `gallery-access` (Edge), `gallery_select`, `gallery_confirm`, `run_gallery_reminders` (SQL) | admin overview, public `/g/[token]` |
| audit | audit_events | written by SQL functions only | recent events |
| lab | none (reads only) | `lab-probe` (Edge), `rls_coverage` (SQL) | Engineering Lab |

A capability may read another capability's tables only through its SQL functions or views. Example: the gallery uses `contacts` (messaging), `appointments` (booking) and `packages`; it does not duplicate them.

## 3. Request lifecycles

### Inbound WhatsApp message (real provider)
1. Meta POSTs to `whatsapp-webhook`. JWT verification is off for this function only; the HMAC is the authentication.
2. Verify `X-Hub-Signature-256` over the raw body with the app secret (constant-time compare). Fail → 401, recorded as `rejected_signature`.
3. Parse with a strict schema. Fail → 200 to the provider (avoid retry storms), recorded as `rejected_invalid_payload`.
4. For each message, call `ingest_inbound(source='provider', phone_number_id, wamid, from, payload)`. The destination is resolved only from `metadata.phone_number_id`. Unknown → `rejected_unknown_destination`. No default tenant exists.
5. Dedup on `(channel_id, provider_message_id)`. A retry returns `duplicate` and does nothing else.
6. Respond 200 quickly; the booking turn runs after the response (`EdgeRuntime.waitUntil`).

### Inbound message (simulator)
1. The browser calls `demo-inbound` with the user's JWT (JWT verification on).
2. The function derives the caller's sandbox from the JWT, never from the request body. The payload is built in WhatsApp Cloud API shape and goes through the same parser and the same `ingest_inbound`, with `source='simulator'` and the caller's sandbox as scope.
3. It awaits the booking turn and returns the full trace for display.
4. Rate limited per sandbox. Adversarial injection is accepted only here and only as a predefined `scenario_id`.

### Booking turn
See section 5.

### Public gallery
1. `/g/[token]` (Next.js) calls `gallery-access` with the token. No login.
2. The function hashes the token (SHA-256), looks it up, checks status and expiry, and returns metadata plus signed URLs (short-lived) for private storage objects.
3. Selection and confirmation go through SQL functions that take the token, lock the gallery row and enforce the package limit and expiry.
4. ZIP download streams from the Edge Function; download events record `initiated`, `url_issued` and `server_completed`. The browser's save to disk is never claimed.

## 4. Tenant resolution and authorization

- **Trusted inputs only.** For webhooks, the tenant comes from `phone_number_id` looked up in `channels`. For the app, it comes from `memberships` of `auth.uid()`. The workspace slug in the URL is navigation, not authorization.
- **Database authorization.** Every tenant table has RLS enabled with policies built on `app.is_member(tenant_id)` and `app.can_write(tenant_id)`. Both are `SECURITY DEFINER`, `stable`, `search_path = ''`.
- **Cross-tenant integrity.** Every tenant table has `unique (tenant_id, id)`, and every child references its parent with a composite FK `(tenant_id, parent_id)`, so a row cannot point at another tenant's row even through a privileged path.
- **Privileged paths.** `SECURITY DEFINER` functions re-check membership or token scope explicitly and are revoked from `public` and `anon` unless they are token-based public functions. The service role bypasses RLS by design; constraints and triggers still apply to it, and it exists only inside Edge Functions.

## 5. AI booking execution boundary

```
inbound text ─► state load (lock request) ─► eligible candidates ─► model (live | simulated | injected)
      ─► structured output ─► deterministic validation (SQL create_offer) ─► server template ─► outbox
```

1. `eligible_slots(request)` returns open, future, unbooked slots of the request's tenant that are not in `booking_rejections` for that request. Only their canonical codes reach the model.
2. The model returns `{intent, slot_code}` with a strict JSON schema. `intent` is one of `propose_slot | ask_clarification | no_suitable_slot | handoff`. The live schema restricts `slot_code` to an enum of the candidate codes; validation still runs because injected outputs bypass that.
3. `create_offer(request_id, slot_code, expected_version, decision_id)` locks the request row, checks the state version, resolves the code inside the request's tenant only, re-checks rejection and availability, then inserts the offer. A `BEFORE INSERT` trigger on `booking_offers` independently refuses any (request, slot) pair that has a rejection.
4. The customer-facing text is rendered on the server from the tenant's template. The model never writes outbound text.
5. Every decision, valid or not, is appended to `ai_decisions` with mode `live | simulated | injected`, the candidates, the raw output and the validation result.

### The invariant and its exact boundary

> Within one booking request, once a rejection of slot S is committed, the system never creates a new offer for S and never submits a message proposing S to the provider.

- The linearization point is the commit of `claim_outbound` (status `queued → submitting`), which locks the booking request row. `record_rejection` takes the same lock.
- If the rejection commits first, the claim sees it, the message becomes `cancelled`, and nothing is sent.
- If the claim commits first, the message counts as already handed to the provider. That message is outside the guarantee because it cannot be recalled. The rejection is still recorded, flagged `after_submission`, and the next turn acknowledges it.
- A customer explicitly asking for a rejected slot does not lift the rule. The reply comes from tenant policy `rejected_slot_rerequest`: `decline` (fixed template plus alternatives) or `handoff` (staff takes over).
- Idempotency: one decision per triggering inbound message (`unique (trigger_message_id)` on `ai_decisions`), so provider retries never produce a second offer.

## 6. Demo-session isolation

- Each visitor signs in anonymously (Supabase anonymous sign-in) and gets a **sandbox**: a private copy of the three synthetic businesses, created by `provision_sandbox()` from the seed template.
- Visitor isolation is tenant isolation. The visitor is a member only of their sandbox's tenants, so the same RLS that separates businesses separates visitors. There is no second mechanism to get wrong.
- Each sandbox also has three synthetic **personas** (one member per business). The Isolation Lab runs probes as these personas.
- Bounds: sandbox TTL 24 h, global cap on active sandboxes, per-sandbox caps on messages, onboarded tenants and live AI calls, and per-sandbox rate limits. `pg_cron` deletes expired sandboxes hourly. "Reset demo" deletes and reprovisions the caller's sandbox.
- Shared read-only assets (gallery photos) live in a private bucket and are reachable only through signed URLs issued after a token check.

## 7. Engineering Lab execution

- **Live probes** run in `lab-probe` (Edge) over a direct Postgres connection as a dedicated login role `lab_runner`, which is a member of `authenticated` and nothing else. Each probe is predefined: `begin; set local role authenticated; set local request.jwt.claims = persona; <probe>; rollback;`. Parameters are limited to tenant ids inside the caller's sandbox. No free-form SQL is accepted.
- **Browser probes** use the visitor's own JWT from supabase-js against a tenant outside their sandbox, so the visitor sees RLS answer their real session.
- **Recorded evidence** comes from CI: test reports with commit SHA, run id and timestamp, imported at build time and labelled as recorded, never as live.

## 8. Frontend structure

```
src/
  app/
    page.tsx                       landing, start demo
    w/[tenant]/(overview|messages|bookings|recruitment|gallery|settings)/
    w/[tenant]/lab/(isolation|ai-safety|integrity|reuse|evidence|architecture)/   inside the shell, scoped to the current business
    g/[token]/                     public gallery (no app shell)
  capabilities/<name>/{server,ui,schema.ts}
  components/ui/                   shadcn/ui primitives
  components/shell/                sidebar, header, command menu
  lib/supabase/{browser,server}.ts publishable key only
supabase/
  migrations/  seed.sql  tests/database/
  functions/{whatsapp-webhook,demo-inbound,gallery-access,lab-probe}/
  functions/_shared/               runtime-neutral TS (schemas, signature, booking guard, templates)
tests/{unit,integration,e2e}/
```

`_shared` uses only Web APIs (Web Crypto, fetch), so Vitest can import it directly and Deno runs it unchanged.

## 9. Deployment

- Vercel: Next.js app, environment holds only the Supabase URL and publishable key.
- Supabase Cloud: Postgres, Auth (anonymous sign-in), Storage (private bucket), Edge Functions, pg_cron. Secrets: WhatsApp app secret and verify token, OpenAI key and model, lab_runner connection string.
- GitHub Actions: starts the local Supabase stack, runs pgTAP, Vitest and Playwright, publishes the evidence report.

Details in [DEPLOYMENT_PLAN.md](DEPLOYMENT_PLAN.md).
