import "server-only";

import { io } from "next/cache";
import { z } from "zod";

import { createClient } from "@/lib/supabase/server";

const tenantRow = z.object({
  id: z.uuid(),
  slug: z.string(),
  name: z.string(),
  industry: z.string(),
  timezone: z.string(),
  locale: z.string(),
  brand: z.record(z.string(), z.unknown()),
  created_at: z.string(),
});

const channelRows = z.array(
  z.object({
    provider: z.string(),
    phone_number_id: z.string(),
    display_phone: z.string(),
    created_at: z.string(),
  }),
);

const capabilityRows = z.array(
  z.object({
    capability_key: z.string(),
    enabled: z.boolean(),
    config: z.unknown(),
    updated_at: z.string(),
  }),
);

const catalogRows = z.array(z.object({ key: z.string(), name: z.string(), description: z.string().nullable() }));

const hashRows = z.array(
  z.object({ tenant_id: z.uuid(), slug: z.string(), config: z.unknown(), config_hash: z.string() }),
);

export interface TenantSettings {
  tenant: z.infer<typeof tenantRow>;
  channels: z.infer<typeof channelRows>;
  capabilities: (z.infer<typeof capabilityRows>[number] & { name: string; description: string | null })[];
  /** Catalog capabilities this business does not have. */
  notEnabled: z.infer<typeof catalogRows>;
  fingerprint: { hash: string; config: unknown } | null;
  readAt: string;
}

/**
 * One business's configuration exactly as stored, read through RLS as the visitor,
 * plus its fingerprint from tenant_config_hashes() (which also runs as the caller).
 */
export async function getTenantSettings(tenantId: string): Promise<TenantSettings | null> {
  const supabase = await createClient();
  const [tenant, channels, capabilities, catalog, hashes] = await Promise.all([
    supabase
      .from("tenants")
      .select("id, slug, name, industry, timezone, locale, brand, created_at")
      .eq("id", tenantId)
      .maybeSingle(),
    supabase
      .from("channels")
      .select("provider, phone_number_id, display_phone, created_at")
      .eq("tenant_id", tenantId)
      .order("phone_number_id"),
    supabase
      .from("tenant_capabilities")
      .select("capability_key, enabled, config, updated_at")
      .eq("tenant_id", tenantId)
      .order("capability_key"),
    supabase.from("capabilities").select("key, name, description").order("key"),
    supabase.rpc("tenant_config_hashes").eq("tenant_id", tenantId),
  ]);
  for (const result of [tenant, channels, capabilities, catalog, hashes]) {
    if (result.error) throw new Error(`Could not read settings: ${result.error.message}`);
  }
  await io();
  const readAt = new Date().toISOString();
  if (!tenant.data) return null;

  const names = new Map(catalogRows.parse(catalog.data ?? []).map((c) => [c.key, c]));
  const caps = capabilityRows.parse(capabilities.data ?? []);
  const hash = hashRows.parse(hashes.data ?? [])[0];
  return {
    tenant: tenantRow.parse(tenant.data),
    channels: channelRows.parse(channels.data ?? []),
    capabilities: caps.map((c) => ({
      ...c,
      name: names.get(c.capability_key)?.name ?? c.capability_key,
      description: names.get(c.capability_key)?.description ?? null,
    })),
    notEnabled: [...names.values()].filter(
      (c) => !caps.some((cap) => cap.capability_key === c.key && cap.enabled),
    ),
    fingerprint: hash ? { hash: hash.config_hash, config: hash.config } : null,
    readAt,
  };
}
