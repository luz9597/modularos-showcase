// Client for the lab-probe Edge Function. The caller's own session goes along as the JWT;
// the function re-reads the caller's personas and businesses itself, so nothing sent from
// here widens what it may probe. Types come from the shared Edge Function code.
import type { SupabaseClient } from "@supabase/supabase-js";

import type { ProbeOutcome, Verdict } from "../../../supabase/functions/_shared/probes.ts";
import { probeRun } from "./schema";

export type { ProbeOutcome, Verdict };

export interface ProbeRun {
  ran_at: string;
  persona: { principal_id: string; display_name: string; tenant: string; name: string };
  target: { tenant_id: string; slug: string; name: string };
  results: ProbeOutcome[];
}

export class LabProbeError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    readonly code: string | null,
  ) {
    super(message);
  }
}

function messageFor(status: number, detail: { error?: string; code?: string }): string {
  if (status === 429 || detail.code === "MO010") {
    return "Rate limit reached for lab probes in your sandbox. Wait a minute and run again.";
  }
  if (status === 401) return "Your demo session has expired. Start the demo again to run probes.";
  if (status === 403) return detail.error ?? "That persona or business is not in your sandbox.";
  if (status === 502) return "The probe connection to the database failed, so no probe ran to completion.";
  return detail.error ?? `The request failed with status ${status}.`;
}

export async function runProbes(
  supabase: SupabaseClient,
  personaId: string,
  targetTenantId: string,
): Promise<ProbeRun> {
  const { data, error } = await supabase.functions.invoke("lab-probe", {
    body: { persona_id: personaId, target_tenant_id: targetTenantId },
  });
  if (error) {
    const response = (error as { context?: unknown }).context;
    if (response instanceof Response) {
      let detail: { error?: string; code?: string } = {};
      try {
        detail = (await response.json()) as typeof detail;
      } catch {
        // Not JSON; the status alone explains it.
      }
      throw new LabProbeError(messageFor(response.status, detail), response.status, detail.code ?? null);
    }
    throw new LabProbeError(error.message, null, null);
  }
  const parsed = probeRun.safeParse(data);
  if (!parsed.success) {
    throw new LabProbeError("The probe function answered in an unexpected shape, so no result is shown.", null, null);
  }
  return parsed.data as ProbeRun;
}
