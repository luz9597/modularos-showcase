# Database Design

Status: design only (Phase 0). Table and function names are the contract the agents build against; changes go through [DECISIONS.md](DECISIONS.md).

## Conventions

- Schemas: `public` for tables exposed through PostgREST, `app` for helper functions, `private` for tables no client role may touch (rate limits, sandbox template).
- Every tenant-scoped table has `tenant_id uuid not null`, `unique (tenant_id, id)`, RLS enabled, and composite FKs `(tenant_id, parent_id)` to its parents.
- Timestamps are `timestamptz`. Every tenant has an IANA `timezone`; local times are rendered from it, never stored as local strings.
- Append-only tables reject `UPDATE`, `DELETE` and `TRUNCATE` with a trigger raising a custom SQLSTATE.
- Custom error codes: `MO001` append-only violation, `MO002` cross-tenant reference, `MO003` rejected slot, `MO004` slot unavailable, `MO005` stale state version, `MO006` immutable version, `MO007` interview locked, `MO008` selection limit, `MO009` gallery expired or confirmed, `MO010` sandbox quota or rate limit, `MO011` model output failed the schema (recorded in validation, not raised).

## Tenancy

| Table | Key columns | Notes |
|---|---|---|
| `sandboxes` | id, owner_user_id unique, created_at, expires_at, kind (`visitor`/`reference`) | One per visitor. The `reference` sandbox serves the real webhook and is never writable by visitors. |
| `tenants` | id, sandbox_id, slug, name, industry, timezone, locale, brand jsonb | `unique (sandbox_id, slug)`, `unique (id, sandbox_id)` |
| `principals` | id, sandbox_id, kind (`visitor`/`persona`), display_name | The visitor's principal id equals `auth.uid()`. Personas have no auth user. |
| `memberships` | tenant_id, principal_id, role (`owner`/`staff`/`viewer`) | PK (tenant_id, principal_id) |
| `capabilities` | key, name, description, config_schema_version | Global catalog, read-only to clients |
| `tenant_capabilities` | tenant_id, capability_key, enabled, config jsonb | Tenant-specific policy and copy. Validated by zod on write plus a SQL shape check. |
| `audit_events` | id, tenant_id, actor_principal_id, action, subject_type, subject_id, data, created_at | Append-only |

Helpers: `app.is_member(tenant_id)`, `app.can_write(tenant_id)`, `app.current_sandbox()`.

## Messaging

| Table | Key columns | Notes |
|---|---|---|
| `channels` | id, tenant_id, sandbox_id, provider, phone_number_id, display_phone | `unique (sandbox_id, phone_number_id)`; FK `(tenant_id, sandbox_id) → tenants(id, sandbox_id)` |
| `contacts` | id, tenant_id, wa_id, name | `unique (tenant_id, wa_id)`. The same phone writing to two businesses is two isolated contacts. |
| `conversations` | id, tenant_id, contact_id, channel_id, last_message_at | |
| `messages` | id, tenant_id, conversation_id, channel_id, direction, provider_message_id, kind, body, payload, created_at | `unique (channel_id, provider_message_id)` is the dedup key |
| `routing_events` | id, sandbox_id, source, phone_number_id, decision, tenant_id null, message_id null, detail, created_at | Append-only. Decisions: `routed`, `duplicate`, `rejected_unknown_destination`, `rejected_invalid_payload`, `rejected_signature` |

`ingest_inbound(p_scope_sandbox, p_source, p_payload_message jsonb)` resolves the channel inside the scope sandbox, upserts contact and conversation, inserts the message with `on conflict do nothing`, writes the routing event and returns the decision. It runs as `SECURITY DEFINER` and is executable only by `service_role`.

## Booking

| Table | Key columns | Notes |
|---|---|---|
| `slots` | id, tenant_id, code, starts_at, ends_at, resource_label, status (`open`/`booked`/`withdrawn`) | `unique (tenant_id, code)`. The code (for example `SLT-7Q2K`) is the canonical id given to the model. |
| `booking_requests` | id, tenant_id, conversation_id, contact_id, status, state_version, current_offer_id | `status`: `open`, `offered`, `confirmed`, `exhausted`, `handed_off`, `cancelled` |
| `booking_rejections` | booking_request_id, slot_id, tenant_id, source_message_id, after_submission bool, created_at | PK (booking_request_id, slot_id). Append-only. |
| `booking_offers` | id, tenant_id, booking_request_id, slot_id, decision_id, status, created_at | `status`: `pending`, `queued`, `submitted`, `superseded`, `cancelled`. Trigger refuses insert when a rejection exists (`MO003`). |
| `appointments` | id, tenant_id, slot_id unique, booking_request_id, contact_id | A slot can be booked once. |
| `ai_decisions` | id, tenant_id, booking_request_id, trigger_message_id unique, mode (`live`/`simulated`/`injected`), model, candidates jsonb, raw_output jsonb, intent, slot_code, validation jsonb, outcome, created_at | Append-only audit of every model decision |
| `outbound_messages` | id, tenant_id, conversation_id, booking_offer_id null, body, status, claimed_at, submitted_at | Outbox. `status`: `queued`, `submitting`, `submitted`, `failed`, `cancelled` |

Functions (all lock `booking_requests` row `FOR UPDATE` first):

- `eligible_slots(request_id)`: candidates for the model.
- `record_rejection(request_id, slot_id, source_message_id)`: inserts the rejection, supersedes pending or queued offers for that slot, cancels their queued outbound messages, bumps `state_version`, flags `after_submission` when the offer's message was already claimed.
- `create_offer(request_id, slot_code, expected_version, decision_id)`: checks version (`MO005`), resolves code inside tenant (unknown or foreign → `MO002` style refusal, logged as `invented_slot` or `foreign_slot`), checks rejection (`MO003`) and availability (`MO004`), inserts the offer, renders nothing.
- `claim_outbound(outbound_id)`: the linearization point. Re-checks rejection and slot status under the lock, then `queued → submitting`, or `cancelled`.
- `confirm_booking(request_id, offer_id)`: creates the appointment, marks the slot booked.

## Recruitment

| Table | Key columns | Notes |
|---|---|---|
| `questions` | id, tenant_id, key, scope (`library`/`candidate`), candidate_id null | Identity only, no text |
| `question_versions` | id, tenant_id, question_id, version, prompt, guidance, created_at | `unique (question_id, version)`. Immutable (`MO006`). |
| `interview_templates`, `template_items` | template_id, question_id, position | Templates point at questions, not versions |
| `candidates` | id, tenant_id, name, role_applied | Synthetic |
| `interviews` | id, tenant_id, candidate_id, template_id, status, started_at, completed_at | |
| `interview_questions` | id, tenant_id, interview_id, question_version_id, position | Bound at `start_interview` to the latest version at that moment. Immutable after insert. |
| `interview_answers` | interview_question_id, tenant_id, answer, recorded_at | Writable only while the interview is in progress (`MO007`) |

`publish_question_version(question_id, prompt, guidance)` inserts version n+1. Nothing that references version n changes, because version rows cannot change and interview rows reference version ids.

## Gallery

| Table | Key columns | Notes |
|---|---|---|
| `packages` | id, tenant_id, name, photo_limit | Shared commercial capability |
| `galleries` | id, tenant_id, contact_id, appointment_id, package_id, token_hash bytea unique, status, created_at, expires_at, confirmed_at | `expires_at = created_at + tenant config expiry_days` (default 7) |
| `gallery_photos` | id, tenant_id, gallery_id, storage_path, width, height, position | Points at shared demo assets |
| `gallery_selections` | gallery_id, photo_id, tenant_id, created_at | Trigger locks the gallery row and enforces limit (`MO008`), expiry and confirmation (`MO009`) |
| `gallery_download_events` | id, tenant_id, gallery_id, photo_id null, kind (`single`/`zip`), stage (`initiated`/`url_issued`/`server_completed`), created_at | Append-only |
| `gallery_reminders` | gallery_id, kind, tenant_id, created_at | PK (gallery_id, kind) makes processing idempotent |

Public functions take the raw token, hash it inside SQL and never expose `galleries` to `anon` directly: `gallery_view(token)`, `gallery_select(token, photo_id, selected)`, `gallery_confirm(token)`, `gallery_record_download(token, photo_id, kind, stage)`.

`run_gallery_reminders(now)` inserts one reminder per eligible gallery (no download, expiring within the configured window, not expired) with `on conflict do nothing`, and returns how many were new.

## Lab support

- `app.rls_coverage()`: lists every table in `public`, whether RLS is enabled and how many policies it has. Used by the dashboard health card and a pgTAP test.
- Role `lab_runner`: `LOGIN NOINHERIT`, member of `authenticated` only, no table grants of its own.

## Seed

`seed.sql` creates the `reference` sandbox and a template copied by `provision_sandbox()`:

- Aurora Residences (residential building management, America/New_York, en/es)
- Forma Studio (photography, America/Sao_Paulo, pt/en)
- Meridian Talent (recruitment, Europe/Lisbon, en)

Each gets channels, contacts, conversations, slots over the next 14 days, a question library with one question already at version 2, galleries at three ages (fresh, expiring within 48 h, expired) and packages. All data is synthetic and labelled as such in the UI.
