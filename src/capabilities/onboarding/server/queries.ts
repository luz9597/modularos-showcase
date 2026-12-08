import "server-only";

import { io } from "next/cache";
import { z } from "zod";

import { createClient } from "@/lib/supabase/server";

import {
  capabilityCatalog,
  fingerprintRows,
  type Capability,
  type FingerprintRead,
  type FingerprintRow,
  type Origin,
} from "../schema";

const originRows = z.array(z.object({ tenant_id: z.uuid().nullable(), action: z.string() }));

/**
 * Reads every business the visitor can see with its configuration fingerprint, as the
 * visitor (tenant_config_hashes runs as the caller, so RLS decides the rows). The
 * origin of each business comes from its audit event, never from its name.
 */
export async function readFingerprints(): Promise<FingerprintRead> {
  const supabase = await createClient();
  const [hashes, audit] = await Promise.all([
    supabase.rpc("tenant_config_hashes"),
    supabase
      .from("audit_events")
      .select("tenant_id, action")
      .in("action", ["tenant.seeded", "tenant.onboarded"]),
  ]);
  if (hashes.error) throw new Error(`Could not read configuration fingerprints: ${hashes.error.message}`);
  if (audit.error) throw new Error(`Could not read audit events: ${audit.error.message}`);
  await io();
  const readAt = new Date().toISOString();

  const origins = new Map<string, Origin>();
  for (const row of originRows.parse(audit.data ?? [])) {
    if (!row.tenant_id) continue;
    origins.set(row.tenant_id, row.action === "tenant.onboarded" ? "added" : "seeded");
  }

  const rows = fingerprintRows.parse(hashes.data ?? []).map(
    (row): FingerprintRow => ({
      tenantId: row.tenant_id,
      slug: row.slug,
      name: row.config.tenant.name,
      timezone: row.config.tenant.timezone,
      capabilities: Object.entries(row.config.capabilities)
        .filter(([, value]) => value.enabled)
        .map(([key]) => key)
        .sort(),
      phoneNumberIds: row.config.channels.map((channel) => channel.phone_number_id),
      hash: row.config_hash,
      origin: origins.get(row.tenant_id) ?? "unknown",
      config: row.config,
    }),
  );
  return { readAt, rows };
}

/** The capability catalog (public.capabilities), readable by every signed-in visitor. */
export async function listCapabilities(): Promise<Capability[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("capabilities").select("key, name, description").order("key");
  if (error) throw new Error(`Could not read capabilities: ${error.message}`);
  return capabilityCatalog.parse(data ?? []);
}

/** Time zone names the runtime knows. The database checks the chosen one again. */
export function listTimezones(): string[] {
  return ["UTC", ...Intl.supportedValuesOf("timeZone").filter((tz) => tz !== "UTC")];
}
