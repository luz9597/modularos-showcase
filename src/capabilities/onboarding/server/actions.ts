"use server";

import { refresh } from "next/cache";

import { createClient } from "@/lib/supabase/server";

import { businessDefinition, onboardReply, type OnboardResult, type ReadResult } from "../schema";
import { readFingerprints } from "./queries";

interface DbError {
  message: string;
  code?: string;
}

/** Human text for what public.onboard_tenant raises. The code is always kept. */
function describe(error: DbError): { ok: false; message: string; code?: string } {
  const code = error.code;
  const message = (() => {
    switch (code) {
      case "MO010":
        return `${error.message}. Reset demo removes the businesses you added.`;
      case "23505":
        return "That phone number id or slug is already used by a business in your sandbox (unique constraint).";
      case "23514":
        return `The database refused a value (check constraint): ${error.message}`;
      case "22023":
        return `The database refused the definition: ${error.message}`;
      case "42501":
        return "Only a demo visitor can add a business to their own sandbox.";
      default:
        return error.message || "The database refused the request.";
    }
  })();
  return { ok: false, message, code };
}

/**
 * Adds a business to the visitor's own sandbox from a definition. The sandbox comes
 * from the session inside public.onboard_tenant, never from this request.
 */
export async function onboardBusiness(raw: unknown): Promise<OnboardResult> {
  const parsed = businessDefinition.safeParse(raw);
  if (!parsed.success) {
    const first = parsed.error.issues[0];
    return { ok: false, message: `Invalid definition at ${first?.path.join(".") || "root"}: ${first?.message ?? "check the fields"}` };
  }
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("onboard_tenant", { p_def: parsed.data });
  if (error) return describe(error);
  const reply = onboardReply.safeParse(data);
  if (!reply.success) return { ok: false, message: "The database sent an unexpected reply." };
  // The new workspace now exists: re-render the shell so the switcher lists it.
  refresh();
  return {
    ok: true,
    ranAt: new Date().toISOString(),
    tenantId: reply.data.tenant_id,
    slug: reply.data.slug,
    sent: parsed.data,
    stored: reply.data.definition,
  };
}

/** A fresh read of every visible business's configuration fingerprint. */
export async function rereadFingerprints(): Promise<ReadResult> {
  try {
    const read = await readFingerprints();
    return { ok: true, ...read };
  } catch (e) {
    return { ok: false, message: e instanceof Error ? e.message : "The read failed." };
  }
}
