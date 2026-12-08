# Decisions

Each entry: decision, why, and what would change it.

## D001 Modular monolith, Postgres as the source of truth
One Next.js app, one Supabase project, capability folders with clear table ownership. Invariants live in SQL so every runtime (Next.js, Deno, CI) shares one enforcement point. Microservices would add network boundaries without adding guarantees.

## D002 Vercel holds no privileged key
Next.js uses only the publishable key and the user's JWT. Privileged work (webhooks, storage signing, AI, lab probes) runs in Supabase Edge Functions. A leaked Vercel environment then exposes nothing privileged.

## D003 Visitor isolation is tenant isolation
Each anonymous visitor gets a sandbox containing their own copy of the three businesses. RLS by tenant membership separates visitors and businesses with one mechanism, and every demo of isolation exercises the real policy.

## D004 Anonymous sign-in instead of shared demo accounts
Shared accounts would let visitors see each other's changes and make the isolation story false. Anonymous users give each visitor a real JWT with no signup.

## D005 Destination resolved only from `phone_number_id`, no default tenant
The display number, sender and message text are not trusted for routing. An unknown destination is logged and refused. A fallback tenant is the classic cross-tenant leak.

## D006 Real webhook and simulator are separate functions with a shared core
`whatsapp-webhook` keeps HMAC verification with no bypass flag. `demo-inbound` authenticates by JWT and scopes to the caller's sandbox. Both call the same parser and `ingest_inbound`, so the simulator proves the real path's logic without weakening it.

## D007 The model chooses from codes; the server writes the words
Structured output limited to `{intent, slot_code}`. Outbound text comes from tenant templates. Removes prompt-injected or hallucinated text from the customer channel entirely.

## D008 Rejection rule enforced three times
Candidate filtering (the model never sees rejected slots), `create_offer` checks, and a trigger on `booking_offers`. The first is for quality, the last two are the guarantee.

## D009 Outbox claim is the linearization point
`claim_outbound` and `record_rejection` lock the same booking request row. Whichever commits first wins, and the losing side is handled explicitly (cancel, or record `after_submission`). This makes the invariant boundary precise instead of "usually".

## D010 Customer re-requesting a rejected slot does not lift the rule
Behaviour comes from tenant policy (`decline` or `handoff`). Keeps the invariant absolute and shows a per-tenant policy without code changes.

## D011 Interview rows reference immutable version rows, no text snapshot
Version rows cannot be updated or deleted, so a reference is as stable as a copy and avoids two sources of truth. A snapshot would be reconsidered only if versions ever had to be deletable (for example, data deletion requests).

## D012 Gallery access by hashed token through definer functions
Only the SHA-256 of a 256-bit token is stored. `anon` has no table access; token functions validate and scope every call. Expired and invalid tokens return the same response.

## D013 Download stages limited to what the server can know
`initiated`, `url_issued`, `server_completed`. No "saved" state, because a browser cannot confirm it.

## D014 Runtime-neutral shared TypeScript
`supabase/functions/_shared` uses only Web APIs, so the same files run in Deno and are tested by Vitest. Avoids a second implementation for tests.

## D015 Evidence comes from CI, labelled
The Evidence page shows CI reports with commit and run id. Live checks are labelled "Run now". No hardcoded pass states.

## D016 No references to any client or evaluator's internal material
The repository describes general multi-tenant patterns only. No proprietary code, documents, data or names of other products' internals.

## D017 Package versions (to verify in step 1a)
Checked on 2026-12-08 with `npm view`: next 16.5.1, react 19.3.1, tailwindcss 4.3.5, @supabase/supabase-js 2.120.0, @supabase/ssr 0.12.7, supabase CLI 3.5.0, vitest 5.1.2, @playwright/test 1.65.2, openai 7.71.0, shadcn 4.24.1, deno 2.9.6. Compatibility is verified at scaffold time before pinning.
