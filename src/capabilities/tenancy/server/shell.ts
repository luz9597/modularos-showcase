import "server-only";

import type { ShellData } from "@/components/shell/types";
import { shellWorkspacesFixture } from "@/dev/fixtures";

/**
 * Loads everything the workspace shell renders for one workspace slug.
 * Returns null when the slug is not one of the caller's workspaces; there is no
 * default or fallback workspace.
 *
 * Temporary: reads the dev fixture. Step 1e replaces the body with tenancy
 * queries scoped by the caller's memberships (the slug is navigation, not authorization).
 */
export async function getShellData(
  tenantSlug: string,
): Promise<ShellData | null> {
  const workspaces = shellWorkspacesFixture;
  const current = workspaces.find((workspace) => workspace.slug === tenantSlug);
  if (!current) return null;
  return { current, workspaces };
}
