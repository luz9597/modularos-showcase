import "server-only";

import { io } from "next/cache";
import { z } from "zod";

import { createClient } from "@/lib/supabase/server";

export interface OverviewStats {
  conversations: number;
  openBookingRequests: number;
  appointments: number;
  openSlotsNext7Days: number;
  blockedDecisions: number;
}

export interface RoutingEventRow {
  id: number;
  created_at: string;
  source: string;
  decision: string;
  phone_number_id: string | null;
  provider_message_id: string | null;
  detail: Record<string, unknown>;
}

const routingEvents = z.array(
  z.object({
    id: z.number(),
    created_at: z.string(),
    source: z.string(),
    decision: z.string(),
    phone_number_id: z.string().nullable(),
    provider_message_id: z.string().nullable(),
    detail: z.record(z.string(), z.unknown()),
  }),
);

function count(result: { count: number | null; error: { message: string } | null }, what: string) {
  if (result.error) throw new Error(`Could not count ${what}: ${result.error.message}`);
  return result.count ?? 0;
}

/** Counts for one workspace, read through RLS as the signed-in visitor. */
export async function getOverviewStats(tenantId: string): Promise<OverviewStats> {
  const supabase = await createClient();
  // The current time is request data: keep it out of the prerendered shell.
  await io();
  const now = new Date();
  const weekAhead = new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000);
  const head = { count: "exact", head: true } as const;

  const [conversations, requests, appointments, slots, blocked] = await Promise.all([
    supabase.from("conversations").select("id", head).eq("tenant_id", tenantId),
    supabase
      .from("booking_requests")
      .select("id", head)
      .eq("tenant_id", tenantId)
      .in("status", ["open", "offered"]),
    supabase.from("appointments").select("id", head).eq("tenant_id", tenantId),
    supabase
      .from("slots")
      .select("id", head)
      .eq("tenant_id", tenantId)
      .eq("status", "open")
      .gt("starts_at", now.toISOString())
      .lte("starts_at", weekAhead.toISOString()),
    supabase
      .from("ai_decisions")
      .select("id", head)
      .eq("tenant_id", tenantId)
      // jsonb containment; supabase-js .contains() would send a Postgres array literal.
      .filter("validation", "cs", JSON.stringify([{ result: "blocked" }])),
  ]);

  return {
    conversations: count(conversations, "conversations"),
    openBookingRequests: count(requests, "booking requests"),
    appointments: count(appointments, "appointments"),
    openSlotsNext7Days: count(slots, "slots"),
    blockedDecisions: count(blocked, "AI decisions"),
  };
}

export async function getRecentRoutingEvents(
  tenantId: string,
  limit = 8,
): Promise<RoutingEventRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("routing_events")
    .select("id, created_at, source, decision, phone_number_id, provider_message_id, detail")
    .eq("tenant_id", tenantId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(`Could not load routing events: ${error.message}`);
  return routingEvents.parse(data ?? []);
}
