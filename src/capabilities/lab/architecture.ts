// Architecture Explorer content: capability boundaries, request lifecycles and where each
// invariant is enforced. Static explanation, kept as typed data so a unit test can check
// it against the migrations (every public table and API function listed exactly once).
// Source: docs/ARCHITECTURE.md section 2 and docs/SECURITY_MODEL.md, with names taken
// from the migrations as built.

export type CapabilityKey = "tenancy" | "messaging" | "booking" | "recruitment" | "gallery" | "lab";

export interface SqlFunction {
  /** Schema-qualified name. Only `public` functions are callable through the API. */
  name: string;
  note: string;
}

export interface CapabilityInfo {
  key: CapabilityKey;
  name: string;
  summary: string;
  tables: string[];
  sqlFunctions: SqlFunction[];
  edgeFunctions: string[];
  routes: string[];
}

export const CAPABILITIES: CapabilityInfo[] = [
  {
    key: "tenancy",
    name: "Tenancy",
    summary: "Sandboxes, businesses, members and which capabilities each business has on. The audit log lives here too.",
    tables: ["sandboxes", "tenants", "principals", "memberships", "capabilities", "tenant_capabilities", "audit_events"],
    sqlFunctions: [
      { name: "public.provision_sandbox", note: "creates the visitor's private copy of the demo businesses" },
      { name: "public.reset_sandbox", note: "deletes and reprovisions the caller's sandbox" },
      { name: "public.onboard_tenant", note: "adds a business from a cleaned definition" },
      { name: "public.tenant_config_hashes", note: "fingerprints each business's configuration, as the caller" },
      { name: "app.create_tenant", note: "the one path that turns a definition into a business" },
      { name: "app.member_tenant_ids", note: "the businesses of auth.uid(), used by every policy" },
      { name: "app.can_write", note: "write check used by API functions" },
    ],
    edgeFunctions: [],
    routes: ["/", "/w/[tenant]", "/w/[tenant]/settings", "/w/[tenant]/lab/reuse"],
  },
  {
    key: "messaging",
    name: "Messaging",
    summary: "WhatsApp channels, contacts, conversations and the routing log. The real webhook and the simulator share one ingestion core.",
    tables: ["channels", "contacts", "conversations", "messages", "routing_events"],
    sqlFunctions: [
      { name: "public.ingest_provider_message", note: "signed provider messages, service role only" },
      { name: "public.simulate_inbound", note: "simulator messages, scoped to the caller's sandbox" },
      { name: "public.record_provider_rejection", note: "logs refused webhook calls, rate limited" },
      { name: "app.ingest_inbound", note: "shared core: route by phone_number_id, dedup, store" },
    ],
    edgeFunctions: ["whatsapp-webhook", "demo-inbound"],
    routes: ["/w/[tenant]/messages"],
  },
  {
    key: "booking",
    name: "Booking",
    summary: "Slots, booking requests, rejections, offers and the outbox. The model only picks among candidate codes; the database decides.",
    tables: [
      "slots",
      "booking_requests",
      "booking_rejections",
      "booking_offers",
      "appointments",
      "booking_turns",
      "ai_decisions",
      "outbound_messages",
    ],
    sqlFunctions: [
      { name: "public.booking_prepare_turn", note: "locks the request and lists eligible candidates" },
      { name: "public.booking_refresh_turn", note: "fresh state for the single retry" },
      { name: "public.booking_apply_decision", note: "validates the model output and acts" },
      { name: "public.claim_outbound", note: "the linearization point before sending" },
      { name: "public.claim_live_ai_call", note: "daily live model budget per sandbox; false means the simulated model answers" },
      { name: "public.mark_outbound_submitted", note: "records the provider message id" },
      { name: "public.record_rejection", note: "takes the same lock as the claim" },
      { name: "public.withdraw_slot", note: "staff action, checks membership first" },
      { name: "app.eligible_slots", note: "open, future, unbooked and not rejected" },
    ],
    edgeFunctions: ["demo-inbound", "whatsapp-webhook"],
    routes: ["/w/[tenant]/lab/ai-safety"],
  },
  {
    key: "recruitment",
    name: "Recruitment",
    summary: "A versioned question library and interviews that keep the exact words they were asked.",
    tables: [
      "candidates",
      "questions",
      "question_versions",
      "interview_templates",
      "template_items",
      "interviews",
      "interview_questions",
      "interview_answers",
    ],
    sqlFunctions: [
      { name: "public.create_question", note: "first version of a question" },
      { name: "public.publish_question_version", note: "appends a version, never edits one" },
      { name: "public.start_interview", note: "binds the current versions at start" },
      { name: "public.record_answer", note: "only while the interview is in progress" },
      { name: "public.complete_interview", note: "locks the interview" },
    ],
    edgeFunctions: [],
    routes: [
      "/w/[tenant]/recruitment",
      "/w/[tenant]/recruitment/interviews",
      "/w/[tenant]/recruitment/interviews/[interview]",
      "/w/[tenant]/recruitment/questions/[question]/compare",
      "/w/[tenant]/lab/integrity",
    ],
  },
  {
    key: "gallery",
    name: "Gallery",
    summary: "Client photo galleries opened by a link token, with a package limit, confirmation and expiry.",
    tables: ["packages", "galleries", "gallery_photos", "gallery_selections", "gallery_download_events", "gallery_reminders"],
    sqlFunctions: [
      { name: "public.gallery_view", note: "token-scoped read" },
      { name: "public.gallery_select", note: "locks the gallery row, enforces the limit" },
      { name: "public.gallery_confirm", note: "locks the selection" },
      { name: "public.gallery_record_download", note: "records what the server can know" },
      { name: "public.issue_gallery_link", note: "staff action, returns a new token once" },
      { name: "public.run_gallery_reminders", note: "idempotent reminder job" },
    ],
    edgeFunctions: ["gallery-access"],
    routes: ["/w/[tenant]/gallery", "/g/[token]"],
  },
  {
    key: "lab",
    name: "Engineering Lab",
    summary: "Reads only. Live probes, coverage and the recorded evidence.",
    tables: [],
    sqlFunctions: [
      { name: "public.lab_personas", note: "personas and businesses of the caller's own sandbox" },
      { name: "public.rls_coverage", note: "RLS flag and policy count of every public table" },
    ],
    edgeFunctions: ["lab-probe"],
    routes: ["/w/[tenant]/lab/isolation", "/w/[tenant]/lab/evidence", "/w/[tenant]/lab/architecture"],
  },
];

export interface LifecycleStep {
  text: string;
  /** Where the step runs. */
  where: "Browser" | "Next.js" | "Edge Function" | "Postgres" | "Provider";
}

export interface Lifecycle {
  key: string;
  title: string;
  entry: string;
  steps: LifecycleStep[];
}

export const LIFECYCLES: Lifecycle[] = [
  {
    key: "webhook",
    title: "Real WhatsApp webhook",
    entry: "supabase/functions/whatsapp-webhook/index.ts",
    steps: [
      { where: "Provider", text: "Meta POSTs the event. JWT verification is off for this function only; the HMAC is the authentication." },
      { where: "Edge Function", text: "Verify X-Hub-Signature-256 over the raw body with the app secret. A bad signature answers 401 and is logged as rejected_signature." },
      { where: "Edge Function", text: "Parse with a strict schema. An unparseable body is logged as rejected_invalid_payload and answered 200 so the provider does not retry it." },
      { where: "Postgres", text: "ingest_provider_message resolves the business only from metadata.phone_number_id. Unknown numbers are refused; there is no default business." },
      { where: "Postgres", text: "Dedup on (channel_id, provider_message_id): a provider retry returns duplicate and does nothing else." },
      { where: "Edge Function", text: "Answer 200, then run the booking turn in the background." },
    ],
  },
  {
    key: "simulator",
    title: "Simulator message",
    entry: "supabase/functions/demo-inbound/index.ts",
    steps: [
      { where: "Browser", text: "The simulator calls demo-inbound with the visitor's JWT." },
      { where: "Edge Function", text: "Build a payload in WhatsApp Cloud API shape and run it through the same parser as the real webhook." },
      { where: "Postgres", text: "simulate_inbound takes the sandbox from the JWT, never from the body, and calls the same ingestion core." },
      { where: "Edge Function", text: "Await the booking turn and return the full trace for display. Rate limited per sandbox." },
    ],
  },
  {
    key: "booking",
    title: "Booking turn",
    entry: "supabase/functions/_shared/booking.ts",
    steps: [
      { where: "Postgres", text: "booking_prepare_turn locks the booking request and returns only eligible slot codes." },
      { where: "Edge Function", text: "The model (simulated, injected or live) returns an intent and a slot code." },
      { where: "Postgres", text: "booking_apply_decision checks the code exists in this business, is not rejected, is still open and the state version is current. A trigger on booking_offers refuses a rejected pair independently." },
      { where: "Postgres", text: "The customer text is rendered from the business's template, never from model output. Every decision is appended to ai_decisions." },
      { where: "Postgres", text: "claim_outbound commits queued to submitting under the same lock record_rejection takes, then the send is recorded." },
    ],
  },
  {
    key: "gallery",
    title: "Public gallery",
    entry: "supabase/functions/gallery-access/index.ts",
    steps: [
      { where: "Browser", text: "/g/[token] opens without an account and calls gallery-access with the token." },
      { where: "Edge Function", text: "The token is hashed and looked up through gallery_view; invalid, expired and unknown tokens look the same." },
      { where: "Edge Function", text: "Photos stay in a private bucket and are reachable only through short-lived signed URLs issued after that check." },
      { where: "Postgres", text: "gallery_select and gallery_confirm lock the gallery row and enforce the package limit and expiry." },
      { where: "Postgres", text: "Downloads record initiated, url_issued and server_completed. Saving to disk is never claimed." },
    ],
  },
];

export interface InvariantInfo {
  id: string;
  statement: string;
  enforcedBy: string[];
  tests: string[];
}

export const INVARIANTS: InvariantInfo[] = [
  {
    id: "S1",
    statement: "A principal reads and writes only businesses it is a member of.",
    enforcedBy: ["RLS on every tenant table", "SELECT-only grants", "membership checks in API functions"],
    tests: ["supabase/tests/database/01_coverage.sql", "supabase/tests/database/02_isolation.sql", "tests/integration/lab.test.ts"],
  },
  {
    id: "S2",
    statement: "No row references another business's row.",
    enforcedBy: ["composite foreign keys on (tenant_id, id)"],
    tests: ["supabase/tests/database/02_isolation.sql"],
  },
  {
    id: "S3",
    statement: "Visitors never touch another sandbox.",
    enforcedBy: ["S1 (a sandbox is a set of businesses)", "sandbox derived from the JWT in Edge Functions"],
    tests: ["supabase/tests/database/02_isolation.sql", "tests/integration/functions.test.ts", "tests/integration/lab.test.ts"],
  },
  {
    id: "S4",
    statement: "A webhook without a valid signature changes nothing.",
    enforcedBy: ["HMAC check before parsing"],
    tests: ["tests/unit/whatsapp.test.ts", "tests/integration/functions.test.ts"],
  },
  {
    id: "S5",
    statement: "Unknown destinations never fall back to a business.",
    enforcedBy: ["lookup by (sandbox, phone_number_id) with no default"],
    tests: ["supabase/tests/database/03_routing.sql", "tests/integration/functions.test.ts"],
  },
  {
    id: "S6",
    statement: "A provider retry is processed once.",
    enforcedBy: ["unique (channel_id, provider_message_id)", "unique (trigger_message_id) on ai_decisions"],
    tests: ["supabase/tests/database/03_routing.sql", "tests/integration/functions.test.ts"],
  },
  {
    id: "S7",
    statement: "A rejected slot is never offered again in the same booking request.",
    enforcedBy: ["booking_apply_decision checks", "booking_offers insert trigger", "candidate filtering before the model"],
    tests: ["supabase/tests/database/04_booking.sql", "tests/integration/functions.test.ts"],
  },
  {
    id: "S8",
    statement: "Nothing proposing a rejected slot is submitted after the rejection commits.",
    enforcedBy: ["claim_outbound and record_rejection lock the same row"],
    tests: ["tests/integration/concurrency.test.ts"],
  },
  {
    id: "S9",
    statement: "Model output never becomes outbound text.",
    enforcedBy: ["server templates only"],
    tests: ["supabase/tests/database/04_booking.sql", "tests/unit/booking.test.ts"],
  },
  {
    id: "S10",
    statement: "Historical interview questions never change.",
    enforcedBy: ["immutable question_versions", "immutable interview_questions"],
    tests: ["supabase/tests/database/06_recruitment.sql", "tests/e2e/journey-4-integrity.spec.ts"],
  },
  {
    id: "S11",
    statement: "Gallery limits and expiry hold regardless of the client.",
    enforcedBy: ["selection trigger with a gallery row lock"],
    tests: ["supabase/tests/database/07_gallery.sql", "tests/integration/gallery.test.ts"],
  },
  {
    id: "S12",
    statement: "Audit and decision history cannot be rewritten.",
    enforcedBy: ["append-only triggers", "no update or delete grants"],
    tests: ["supabase/tests/database/04_booking.sql", "supabase/tests/database/07_gallery.sql"],
  },
];
