# Product Spec

Status: design only (Phase 0).

## Purpose

ModularOS is an engineering showcase: one platform, three synthetic businesses, shared capabilities configured per business. An evaluator should be able to open a link, start a private demo session without an account, and check the guarantees for themselves in a few minutes.

It is an independent project. It is not a copy, modification or assessment of any existing product.

## Audience

A technical founder evaluating an engineering partner. They know the domain, will read code, and will try to break things.

## Demonstration businesses

| Business | Industry | Capabilities on | Distinguishing config |
|---|---|---|---|
| Aurora Residences | residential building management | messaging, booking (amenity and maintenance visits) | `rejected_slot_rerequest: handoff`, English and Spanish templates |
| Forma Studio | photography | messaging, booking (sessions), gallery | 10-photo package, 7-day gallery expiry |
| Meridian Talent | recruitment | messaging, booking (interviews), recruitment | structured interview templates |

Differences come from `tenant_capabilities.config`, never from code that checks a business name. A CI check fails the build if a business name appears in application code outside seed data and tests.

## Modules

| Module | Essential (MVP) | Later |
|---|---|---|
| A. Operations dashboard | shell, workspace switcher, per-business overview from real sandbox data | recent events, engineering health card |
| B. Multi-tenant messaging | real webhook with HMAC, simulator, routing by `phone_number_id`, dedup, routing log | config-only onboarding wizard |
| C. Deterministic booking assistant | full invariant, eight adversarial scenarios, simulated model | live OpenAI mode, concurrency demo in UI |
| D. Versioned recruitment | library, versions, interviews, compare view | candidate-specific questions UI polish |
| E. Client photo gallery | token access, grid, preview, limits, confirm, single download, expiry | ZIP, reminders job UI, admin overview |
| F. Engineering Lab | AI Safety Lab, Historical Integrity Lab | Isolation Lab probes, Capability Reuse Lab, Evidence, Architecture Explorer |

The full list of required behaviour per module is the Phase 0 directive; this table only orders it.

## Critical user journeys

1. **First visit.** Landing → "Start demo" → sandbox created → Aurora overview. Under 5 seconds on a cold start.
2. **Routing.** Simulator → pick destination number (Forma) → send → trace shows signature path skipped (simulator), number resolved to Forma, contact and conversation created, dedup key. Send the same message id again → `duplicate`. Send to an unknown number → rejected, no tenant touched.
3. **Booking safety.** AI Safety Lab → "Run all" → eight scenarios, each with candidates, model output (labelled), checks, outcome. Open one and inspect the audit row.
4. **Historical integrity.** Integrity Lab → publish version 2 of a question → start a new interview → side-by-side compare shows the old interview still on version 1 → "Verify" re-reads both from the database.
5. **Gallery.** Admin → open Forma's client gallery link on a phone → select up to the package limit → limit blocks the 11th → confirm → downloads.
6. **Onboarding by config.** Reuse Lab → add a fourth business with a new number and two capabilities → send a simulated message to it → routed. Existing businesses' config hash unchanged.
7. **Isolation.** Isolation Lab → persona of Aurora tries to read and write Forma rows → 0 rows and permission errors, each with the enforcing layer named.
8. **Evidence.** Evidence page → latest CI report with commit, date and counts → link to the run.

## Honesty rules for the UI

- Synthetic data is labelled synthetic.
- Model output shows its mode: Live model (with model name), Simulated, or Injected adversarial output.
- Test results show their source: Run now (live in this session), Recorded CI report (with commit and date), or Explanation.
- No static green PASS badges. A check shows a result only after it has run.
- Download status never says "saved".

## Out of scope

Real WhatsApp numbers, real customers, payments, email or SMS delivery, multi-region, SSO, a mobile app, and any claim about another product's code or security.
