import "server-only";

import { io } from "next/cache";

import { createClient } from "@/lib/supabase/server";

import { coverageRows, labScope, type CoverageRow, type LabScope } from "../schema";

export type ScopeResult =
  | { kind: "ok"; scope: LabScope }
  | { kind: "error"; message: string; code: string | null };

/**
 * The personas and businesses of the caller's own sandbox, from lab_personas() as the
 * caller. The same function gates lab-probe, so the choices offered here are exactly
 * the ones the probe will accept.
 */
export async function loadLabScope(): Promise<ScopeResult> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("lab_personas");
  if (error) {
    const message =
      error.code === "MO010"
        ? "Rate limit reached for lab probes in your sandbox. Wait a minute and reload."
        : error.code === "42501"
          ? "Only a demo visitor can run probes, and only inside their own sandbox."
          : "Could not read the personas of your sandbox.";
    return { kind: "error", message, code: error.code ?? null };
  }
  const parsed = labScope.safeParse(data);
  if (!parsed.success) return { kind: "error", message: "Unexpected answer from lab_personas().", code: null };
  return { kind: "ok", scope: parsed.data };
}

export type CoverageResult =
  | { kind: "ok"; rows: CoverageRow[]; readAt: string }
  | { kind: "error"; message: string };

/** rls_coverage() as the caller, read at request time. */
export async function loadCoverage(): Promise<CoverageResult> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("rls_coverage");
  await io();
  const readAt = new Date().toISOString();
  if (error) return { kind: "error", message: `rls_coverage() failed with ${error.code ?? "an error"}.` };
  const parsed = coverageRows.safeParse(data);
  if (!parsed.success) return { kind: "error", message: "Unexpected answer from rls_coverage()." };
  return { kind: "ok", rows: parsed.data, readAt };
}
