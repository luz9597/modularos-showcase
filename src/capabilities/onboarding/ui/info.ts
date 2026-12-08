// "Why it matters" content for the Capability Reuse Lab. Names point at real code.

export const ONBOARDING_SQL = "supabase/migrations/20261208001000_onboarding.sql";
export const ONBOARDING_TEST = "supabase/tests/database/09_onboarding.sql";
const MESSAGING_SQL = "supabase/migrations/20261208000200_messaging.sql";

export interface EnforcedBy {
  name: string;
  kind: "SQL function" | "RLS" | "Constraint" | "Test";
  file: string;
  note: string;
}

export const REUSE_INFO = {
  why: "Adding a business should be a change of data, not of code. If onboarding needed a code path of its own, every business would be a special case and a change for one could break another.",
  invariant:
    "A business is a definition: name, number, capabilities and their config. Nothing in the application branches on which business it is, and adding one leaves the others' configuration untouched.",
  enforcedBy: [
    {
      name: "app.create_tenant",
      kind: "SQL function",
      file: ONBOARDING_SQL,
      note: "The only code that turns a definition into a business. The seed loops over the demo definitions through it; onboarding passes your cleaned definition through it.",
    },
    {
      name: "app.clean_business_definition",
      kind: "SQL function",
      file: ONBOARDING_SQL,
      note: "Keeps whitelisted fields only and checks every value. Unknown keys are dropped; contacts are never taken from the caller.",
    },
    {
      name: "public.onboard_tenant",
      kind: "SQL function",
      file: ONBOARDING_SQL,
      note: "Derives your sandbox from the session, allows three added businesses per sandbox (MO010) and records tenant.onboarded in audit_events.",
    },
    {
      name: "public.tenant_config_hashes",
      kind: "RLS",
      file: ONBOARDING_SQL,
      note: "Runs as the caller, so RLS decides which businesses it fingerprints. SHA-256 over the canonical jsonb text of tenant fields, channels and capability config.",
    },
    {
      name: "channels (sandbox_id, phone_number_id) unique",
      kind: "Constraint",
      file: MESSAGING_SQL,
      note: "A number belongs to one business in a sandbox, so routing by phone_number_id has exactly one answer.",
    },
    {
      name: "09_onboarding.sql",
      kind: "Test",
      file: ONBOARDING_TEST,
      note: "pgTAP: the new business has exactly its capabilities, unknown keys are dropped, the three fingerprints are unchanged, its number routes to it, the cap holds, another visitor is untouched.",
    },
  ] satisfies EnforcedBy[],
};
