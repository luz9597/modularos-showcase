import "server-only";

import { cache } from "react";
import { z } from "zod";

import type { ShellData, ShellWorkspace } from "@/components/shell/types";
import { createClient } from "@/lib/supabase/server";

const tenantRows = z.array(
  z.object({
    id: z.string(),
    slug: z.string(),
    name: z.string(),
    industry: z.string(),
    brand: z.object({ color: z.string().optional() }).passthrough().nullable(),
    tenant_capabilities: z.array(
      z.object({ capability_key: z.string(), enabled: z.boolean() }),
    ),
  }),
);

/**
 * Every workspace the signed-in visitor is a member of. RLS decides the rows; there is
 * no filter here that could widen or narrow them. Deduplicated per request.
 */
export const listWorkspaces = cache(async (): Promise<ShellWorkspace[]> => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("tenants")
    .select("id, slug, name, industry, brand, created_at, tenant_capabilities(capability_key, enabled)")
    .order("created_at")
    .order("slug");
  if (error) throw new Error(`Could not load workspaces: ${error.message}`);
  return tenantRows.parse(data ?? []).map((row) => ({
    id: row.id,
    slug: row.slug,
    name: row.name,
    industry: row.industry,
    brandColor: row.brand?.color ?? "",
    capabilities: row.tenant_capabilities
      .filter((capability) => capability.enabled)
      .map((capability) => capability.capability_key)
      .sort(),
  }));
});

/**
 * Loads everything the workspace shell renders for one slug. Returns null when the
 * slug is not one of the caller's workspaces (or there is no session). There is no
 * default or fallback workspace; the slug is navigation, not authorization.
 */
export async function getShellData(tenantSlug: string): Promise<ShellData | null> {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) return null;

  const workspaces = await listWorkspaces();
  const current = workspaces.find((workspace) => workspace.slug === tenantSlug);
  if (!current) return null;
  return { current, workspaces };
}

/** The current workspace for a page under /w/[tenant], or null. */
export async function getWorkspace(tenantSlug: string): Promise<ShellWorkspace | null> {
  const workspaces = await listWorkspaces();
  return workspaces.find((workspace) => workspace.slug === tenantSlug) ?? null;
}
