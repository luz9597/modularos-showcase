"use server";

import { z } from "zod";

import { createClient } from "@/lib/supabase/server";

import { galleryToken } from "../schema";

export type IssueLinkResult = { token: string } | { error: string };
export type RemindersResult = { newReminders: number; ranAt: string } | { error: string };

function describe(error: { message: string; code?: string }): string {
  if (error.code === "MO010") return "The demo is rate limited. Try again in a minute.";
  if (error.code === "42501") return "Your role in this workspace cannot do that.";
  return error.message || "Something went wrong.";
}

/**
 * Issues a fresh client link. The database returns the raw token once and stores only
 * its SHA-256; any previous link for this gallery stops working.
 */
export async function issueGalleryLink(galleryId: string): Promise<IssueLinkResult> {
  const id = z.uuid().safeParse(galleryId);
  if (!id.success) return { error: "Unknown gallery." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("issue_gallery_link", { p_gallery_id: id.data });
  if (error) return { error: describe(error) };
  const reply = z.object({ token: galleryToken }).safeParse(data);
  if (!reply.success) return { error: "The database sent an unexpected reply." };
  return { token: reply.data.token };
}

/**
 * Runs the same reminder job pg_cron runs hourly, for one workspace. Membership and
 * write access are checked in SQL; the id here is only which workspace to run.
 */
export async function runGalleryReminders(tenantId: string): Promise<RemindersResult> {
  const id = z.uuid().safeParse(tenantId);
  if (!id.success) return { error: "Unknown workspace." };
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("run_gallery_reminders", { p_tenant_id: id.data });
  if (error) return { error: describe(error) };
  const reply = z.object({ new_reminders: z.number().int().nonnegative() }).safeParse(data);
  if (!reply.success) return { error: "The database sent an unexpected reply." };
  return { newReminders: reply.data.new_reminders, ranAt: new Date().toISOString() };
}
