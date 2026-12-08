// Shapes the Isolation Lab reads from the database and from lab-probe. Parsed at the
// boundary; the probe outcome itself is typed by the shared Edge Function code.
import { z } from "zod";

export const labScope = z.object({
  sandbox_id: z.uuid(),
  personas: z.array(
    z.object({
      principal_id: z.uuid(),
      display_name: z.string(),
      tenant_id: z.uuid(),
      slug: z.string(),
      name: z.string(),
    }),
  ),
  tenants: z.array(z.object({ tenant_id: z.uuid(), slug: z.string(), name: z.string() })),
});
export type LabScope = z.infer<typeof labScope>;
export type LabPersona = LabScope["personas"][number];
export type LabTenant = LabScope["tenants"][number];

export const coverageRows = z.array(
  z.object({
    table_name: z.string(),
    rls_enabled: z.boolean(),
    policy_count: z.number().int(),
  }),
);
export type CoverageRow = z.infer<typeof coverageRows>[number];

const dbError = z.object({ code: z.string(), message: z.string() });

export const probeOutcome = z.object({
  probe: z.string(),
  kind: z.enum(["read", "write"]),
  label: z.string(),
  statement: z.string(),
  existing: z.number().nullable(),
  own_rows: z.number().nullable().optional(),
  persona_rows: z.number().nullable().optional(),
  rows_affected: z.number().nullable().optional(),
  returned: z.unknown().optional(),
  error: dbError.nullable().optional(),
  verdict: z.enum(["blocked", "leak", "inconclusive"]),
  layer: z.string(),
  explanation: z.string(),
});

export const probeRun = z.object({
  ran_at: z.string(),
  persona: z.object({
    principal_id: z.uuid(),
    display_name: z.string(),
    tenant: z.string(),
    name: z.string(),
  }),
  target: z.object({ tenant_id: z.uuid(), slug: z.string(), name: z.string() }),
  results: z.array(probeOutcome),
});
