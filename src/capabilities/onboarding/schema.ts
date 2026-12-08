// Shapes at the onboarding boundary: the business definition the visitor sends, the
// stored definition the database returns, and configuration fingerprints read through
// RLS. Importable from Server and Client Components (no server-only code here).
import { z } from "zod";

/** Same pattern as the tenants_slug_check table constraint. */
export const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{1,39}$/;
const HHMM = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

/** Template keys app.clean_business_definition accepts. Others are refused (22023). */
export const TEMPLATE_KEYS = [
  "offer",
  "rerequest_declined",
  "no_slots",
  "clarify",
  "handoff",
  "confirm_prompt",
  "confirmed",
  "slot_taken",
] as const;

const capabilityConfigs = {
  messaging: z
    .object({ greeting: z.string().trim().max(80, "Greeting is at most 80 characters").optional() })
    .strict(),
  booking: z
    .object({
      rejected_slot_rerequest: z.enum(["decline", "handoff"]),
      resource: z.string().trim().min(2, "Resource needs 2 to 60 characters").max(60, "Resource needs 2 to 60 characters"),
      local_times: z
        .array(z.string().regex(HHMM, "Times are HH:MM, for example 09:30"))
        .min(1, "Give one to eight local times")
        .max(8, "Give one to eight local times"),
      templates: z
        .partialRecord(z.enum(TEMPLATE_KEYS), z.string().trim().min(5, "Templates need 5 to 300 characters").max(300))
        .optional(),
    })
    .strict(),
  gallery: z
    .object({
      expiry_days: z.number({ error: "Enter a whole number" }).int().min(1, "Expiry is 1 to 30 days").max(30, "Expiry is 1 to 30 days"),
      reminder_hours: z.number({ error: "Enter a whole number" }).int().min(1, "Reminder is 1 to 168 hours").max(168, "Reminder is 1 to 168 hours"),
    })
    .strict(),
  recruitment: z
    .object({ default_template: z.string().trim().max(80, "At most 80 characters").optional() })
    .strict(),
};

/**
 * A business definition as the visitor sends it. The database checks it again in
 * app.clean_business_definition and keeps only whitelisted fields; this schema only
 * stops malformed input at the app boundary.
 */
export const businessDefinition = z
  .object({
    slug: z.string().regex(SLUG_PATTERN, "Lowercase letters, digits and dashes, 2 to 40, starting with a letter or digit"),
    name: z.string().trim().min(2, "Name needs 2 to 80 characters").max(80, "Name needs 2 to 80 characters"),
    industry: z.string().trim().min(2, "Industry needs 2 to 80 characters").max(80, "Industry needs 2 to 80 characters"),
    timezone: z.string().min(1, "Choose a time zone").max(64),
    brand: z
      .object({
        color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Use a #rrggbb colour"),
        initials: z.string().regex(/^[A-Z]{1,3}$/, "One to three capital letters"),
      })
      .strict(),
    phone_number_id: z.string().regex(/^[0-9]{6,20}$/, "6 to 20 digits"),
    display_phone: z.string().trim().min(3, "3 to 30 characters").max(30, "3 to 30 characters"),
    capabilities: z
      .object({
        messaging: capabilityConfigs.messaging.optional(),
        booking: capabilityConfigs.booking.optional(),
        gallery: capabilityConfigs.gallery.optional(),
        recruitment: capabilityConfigs.recruitment.optional(),
      })
      // Capabilities without config fields here are sent with an empty config; the
      // database refuses keys that are not in public.capabilities.
      .catchall(z.object({}).strict())
      .refine((caps) => Object.keys(caps).length > 0, "Choose at least one capability"),
  })
  .strict();
export type BusinessDefinition = z.infer<typeof businessDefinition>;

/** What public.onboard_tenant returns: the cleaned definition as stored. */
export const onboardReply = z.object({
  tenant_id: z.uuid(),
  slug: z.string(),
  definition: z.record(z.string(), z.unknown()),
});

export const capabilityCatalog = z.array(
  z.object({ key: z.string(), name: z.string(), description: z.string().nullable() }),
);
export type Capability = z.infer<typeof capabilityCatalog>[number];

/** One row of public.tenant_config_hashes(). */
export const fingerprintRows = z.array(
  z.object({
    tenant_id: z.uuid(),
    slug: z.string(),
    config: z
      .object({
        tenant: z.object({ name: z.string(), timezone: z.string() }).passthrough(),
        channels: z.array(z.object({ phone_number_id: z.string(), display_phone: z.string() }).passthrough()),
        capabilities: z.record(z.string(), z.object({ enabled: z.boolean(), config: z.unknown() }).passthrough()),
      })
      .passthrough(),
    config_hash: z.string().regex(/^[0-9a-f]{64}$/),
  }),
);

export type Origin = "seeded" | "added" | "unknown";

export interface FingerprintRow {
  tenantId: string;
  slug: string;
  name: string;
  timezone: string;
  capabilities: string[];
  phoneNumberIds: string[];
  hash: string;
  /** Where the business came from, read from audit_events (tenant.seeded or tenant.onboarded). */
  origin: Origin;
  /** The exact JSON the hash is computed over. */
  config: unknown;
}

export interface FingerprintRead {
  readAt: string;
  rows: FingerprintRow[];
}

export type ActionError = { ok: false; message: string; code?: string };

export type OnboardResult =
  | {
      ok: true;
      ranAt: string;
      tenantId: string;
      slug: string;
      sent: BusinessDefinition;
      stored: Record<string, unknown>;
    }
  | ActionError;

export type ReadResult = ({ ok: true } & FingerprintRead) | ActionError;
