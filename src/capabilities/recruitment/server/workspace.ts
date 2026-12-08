import "server-only";

import { listWorkspaces } from "@/capabilities/tenancy/server/shell";
import type { ShellWorkspace } from "@/components/shell/types";

import { RECRUITMENT_CAPABILITY } from "../schema";

export type RecruitmentWorkspace =
  | { kind: "missing" }
  | { kind: "disabled"; workspace: ShellWorkspace; suggestion?: ShellWorkspace }
  | { kind: "enabled"; workspace: ShellWorkspace };

/**
 * Resolves the slug against the visitor's own workspaces (RLS-filtered) and reports
 * whether recruitment is enabled there. No slug or business name is special-cased.
 */
export async function resolveRecruitmentWorkspace(slug: string): Promise<RecruitmentWorkspace> {
  const workspaces = await listWorkspaces();
  const workspace = workspaces.find((w) => w.slug === slug);
  if (!workspace) return { kind: "missing" };
  if (workspace.capabilities.includes(RECRUITMENT_CAPABILITY)) return { kind: "enabled", workspace };
  return {
    kind: "disabled",
    workspace,
    suggestion: workspaces.find((w) => w.capabilities.includes(RECRUITMENT_CAPABILITY)),
  };
}
