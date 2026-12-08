import "server-only";

import { z } from "zod";

import { createClient } from "@/lib/supabase/server";

const activityRows = z.array(
  z.object({
    id: z.number(),
    created_at: z.string(),
    actor: z.string(),
    action: z.string(),
    subject_type: z.string().nullable(),
    data: z.record(z.string(), z.unknown()),
  }),
);

export type ActivityRow = z.infer<typeof activityRows>[number];

/**
 * Latest audit events of one workspace, read through RLS as the visitor (members see
 * their businesses' events only). The id is a filter, not authorization.
 */
export async function getRecentActivity(tenantId: string, limit = 10): Promise<ActivityRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("audit_events")
    .select("id, created_at, actor, action, subject_type, data")
    .eq("tenant_id", tenantId)
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(limit);
  if (error) throw new Error(`Could not load recent activity: ${error.message}`);
  return activityRows.parse(data ?? []);
}

/** The signed-in visitor's user id, to show their own actions as "You". */
export async function currentUserId(): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getClaims();
  const sub = data?.claims?.sub;
  return typeof sub === "string" ? sub : null;
}
