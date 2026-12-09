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

## D018 Local stack on ports 245xx and a dedicated Docker network
This machine's Docker had no free predefined address pools, and ports in the 557xx range sit inside the Linux ephemeral range (32768 to 60999), where a bind failed. The stack runs on 245xx with `--network-id modularos_net` (an explicit /24). `supabase test db` assumes the default network name, so pgTAP runs through `scripts/test-db.sh` (psql plus TAP parsing).

## D019 Append-only allows exactly one deletion path: the table owner
Purging a sandbox must remove its history. FK cascades run as the table owner, so `app.reject_mutation` lets a DELETE through only when `current_user` is the owner. Every application role, `service_role` included, is refused (`MO001`). Updates and truncates are always refused.

## D020 Routing refusals visible to the sandbox owner only
Found by the isolation suite on day 1: the first policy showed every routing event in a sandbox to everyone in it, so Aurora staff could see Forma's traffic. Routed events now follow tenant membership; refusals that never reached a business are visible only to the visitor who owns the sandbox. Principals are visible only to colleagues who share a business.

## D021 Booking functions are callable by the service role only
`booking_prepare_turn`, `booking_apply_decision`, `claim_outbound`, `mark_outbound_submitted` and `record_rejection` are not exposed to signed-in users. Otherwise a visitor could write a decision labelled `live` with any output. The Edge Function is the only caller and sets the mode.

## D022 Free text never books
A booking is created only by the Confirm button (an interactive reply id the server issued). Free-text acceptance gets a confirmation prompt. A model misreading intent can therefore remove a slot (safe) but never book one.

## D023 Invalid model output falls back to a server decision
When the output is blocked or malformed, the server offers the earliest eligible slot (or the no-slots message) and records `server_fallback` in the validation list. The customer always gets a valid answer; the model's text never reaches them.

## D024 Mutation check as part of the suite
`scripts/mutate.py` disables 14 guards one at a time (policies, composite FK, dedup key, each check in `booking_apply_decision`, the offer trigger, both claim re-checks, append-only, template rendering). Each must turn the suite red. Result on 2026-12-08: 14 of 14 caught; with the P2 and P3 guards 23 of 23, 25 of 25 after D025, 28 of 28 after D027, 29 of 29 after D030. `mutate.py <substring>` runs a subset.

## D025 Recruitment writes are bounded per business
Found while building the recruitment UI: `create_question`, `publish_question_version` and `start_interview` had no quota, so a visitor could grow a sandbox without bound until expiry. `app.assert_writer` now applies a 60 per minute limit per business, and insert triggers cap questions (60), question versions (400) and interviews (100) per business, all raising `MO010`. The caps count rows without a lock, so two concurrent inserts can pass by one each; they bound a demo sandbox and are not invariants. Covered by `08_limits.sql` and two mutations.

## D026 The Integrity Lab reports the layer that actually refused
A visitor's direct `UPDATE` of a question version is refused by table privileges (`42501`) before the `MO006` trigger runs. The lab shows that code and names the privilege layer, re-reads the row to show it is unchanged, and states that the trigger is a second layer covered by pgTAP. It does not claim to have run the trigger.

## D027 Seeded and onboarded businesses share one creation path
`app.create_tenant(sandbox, visitor, definition)` is the only code that turns a definition into a business; the seed loops over the three demo definitions through it, and `public.onboard_tenant` passes the visitor's cleaned definition through it. `app.clean_business_definition` keeps only whitelisted fields and checks every value; contacts are never taken from the caller. A visitor may add three businesses to their own sandbox. `public.tenant_config_hashes()` runs as the caller (RLS decides what it sees) and fingerprints each business's configuration, so the Reuse Lab can show the existing businesses unchanged. Covered by `09_onboarding.sql` and three mutations.

## D028 Isolation probes: catalog checks in pgTAP, a real login in integration
`SET ROLE` permission is checked against the session user, not the current role, so a pgTAP session that switches to `lab_runner` can still become anything the test user can. That test would have passed for the wrong reason. pgTAP checks the catalog instead (`pg_has_role(..., 'SET')`, `has_table_privilege`), and the integration suite logs in as `lab_runner` with its password and tries `service_role`, `postgres` and `supabase_admin` for real. Probe verdicts never assume: a read is "blocked" only when the visitor's own session counts real rows that the persona did not see; zero rows with nothing to see is "inconclusive"; an unexpected error is "inconclusive", not protection.

## D029 Evidence is a recorded run, committed with the commit it ran on
`pnpm evidence` runs pgTAP, unit, integration, Playwright and the mutation check and writes `evidence/latest.json` from each runner's own output (TAP lines, Vitest and Playwright JSON reporters, mutation KILLED/SURVIVED lines). It records the commit, whether the tree was dirty, the time and the environment. A suite that was not run is absent, not zero. The Evidence page labels it "Recorded local run" or "Recorded CI run" and compares its commit with the build's; a report is never shown as live. Once CI exists it produces the file before the build.

## D030 Live model: opt-in, budgeted, labelled, and never trusted
`_shared/openai.ts` calls Chat Completions with Structured Outputs in strict mode. The schema limits `slot_code` to this turn's candidate codes (or null), and the output still goes through `booking_apply_decision` like every other provider; the model never writes customer text. A live turn needs `LIVE_AI_ENABLED=true`, `OPENAI_API_KEY` and `OPENAI_MODEL` (no default model name) and a yes from `claim_live_ai_call` (20 a day per sandbox, 500 a day overall, service role only). Otherwise the simulated model answers, the decision is stored as `simulated`, and the response carries `model_note` so the UI says why. Refusals, empty answers, API errors and timeouts throw, and the server falls back to its own decision (D023). The simulator offers the live option only when the deployment reports one. The AI Safety Lab scenarios stay simulated and injected so they are reproducible.


## D031 Real CC0 photographs, no identifiable faces
The gallery uses 24 photographs released under CC0 on Wikimedia Commons (all Unsplash imports from its CC0 period), credited in `assets/LICENSES.md` with their source pages. CC0 clears copyright but not the consent of the people pictured, so frames with an identifiable face were left out: hands, silhouettes, flowers and autumn scenes suit a portrait studio without that problem. Images are cropped to 4:5, resized to 1200 x 1500 and saved as WebP with no original metadata. Each seeded photo carries a description as alt text (`20261209000100_demo_photo_alt.sql`).

## D032 History rewritten once, before the first push
Before anything was published, the history was rewritten to drop a private time log that had lived in `docs/` and to replace a personal commit email with the GitHub noreply address. The final tree did not change. Commit hashes did, so evidence reports committed before the rewrite name commits that no longer exist; the current `evidence/latest.json` names a commit in this history.
