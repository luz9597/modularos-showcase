"use server";

import { redirect } from "next/navigation";
import { z } from "zod";

import { createClient } from "@/lib/supabase/server";

const sandboxInfo = z.object({
  sandbox_id: z.string(),
  expires_at: z.string(),
  first_tenant: z.string().regex(/^[a-z0-9-]{2,40}$/).nullable(),
});

export type ActionResult = { error: string } | undefined;

function describe(error: { message: string; code?: string }): string {
  if (error.code === "MO010") return "The demo is at capacity or rate limited. Try again in a minute.";
  return error.message || "Something went wrong.";
}

/**
 * Signs the visitor in anonymously (unless a session exists), provisions their private
 * sandbox (idempotent), then opens the first workspace.
 */
export async function startDemo(): Promise<ActionResult> {
  const supabase = await createClient();
  const { data: claims } = await supabase.auth.getClaims();
  if (!claims?.claims?.sub) {
    const { error } = await supabase.auth.signInAnonymously();
    if (error) return { error: `Could not start a session: ${error.message}` };
  }
  const { data, error } = await supabase.rpc("provision_sandbox");
  if (error) return { error: describe(error) };
  const sandbox = sandboxInfo.parse(data);
  if (!sandbox.first_tenant) return { error: "The sandbox has no workspaces." };
  redirect(`/w/${sandbox.first_tenant}`);
}

/** Deletes the visitor's sandbox, provisions a fresh copy and opens its first workspace. */
export async function resetDemo(): Promise<ActionResult> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("reset_sandbox");
  if (error) return { error: describe(error) };
  const sandbox = sandboxInfo.parse(data);
  if (!sandbox.first_tenant) return { error: "The sandbox has no workspaces." };
  redirect(`/w/${sandbox.first_tenant}`);
}
