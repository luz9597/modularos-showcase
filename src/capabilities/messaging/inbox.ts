import "server-only";

import { z } from "zod";

import { createClient } from "@/lib/supabase/server";

const conversationRows = z.array(
  z.object({
    id: z.string(),
    last_message_at: z.string(),
    contacts: z.object({ name: z.string().nullable(), wa_id: z.string() }).nullable(),
  }),
);
export type ConversationRow = z.infer<typeof conversationRows>[number];

const messageRows = z.array(
  z.object({
    id: z.string(),
    direction: z.enum(["inbound", "outbound"]),
    kind: z.string(),
    body: z.string(),
    payload: z.record(z.string(), z.unknown()),
    created_at: z.string(),
    provider_message_id: z.string(),
  }),
);
export type MessageRow = z.infer<typeof messageRows>[number];

const channelRows = z.array(
  z.object({
    phone_number_id: z.string(),
    display_phone: z.string(),
    tenant_id: z.string(),
    tenants: z.object({ name: z.string(), slug: z.string() }).nullable(),
  }),
);
export interface Destination {
  phoneNumberId: string;
  displayPhone: string;
  tenantId: string;
  name: string;
  slug: string;
}

export async function listConversations(tenantId: string): Promise<ConversationRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("conversations")
    .select("id, last_message_at, contacts(name, wa_id)")
    .eq("tenant_id", tenantId)
    .order("last_message_at", { ascending: false })
    .limit(30);
  if (error) throw new Error(`Could not load conversations: ${error.message}`);
  return conversationRows.parse(data ?? []);
}

/** The latest 50 messages of one conversation, oldest first. */
export async function listMessages(
  tenantId: string,
  conversationId: string,
): Promise<MessageRow[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("messages")
    .select("id, direction, kind, body, payload, created_at, provider_message_id")
    .eq("tenant_id", tenantId)
    .eq("conversation_id", conversationId)
    .order("created_at", { ascending: false })
    .limit(50);
  if (error) throw new Error(`Could not load messages: ${error.message}`);
  return messageRows.parse(data ?? []).reverse();
}

/** Every business number in the visitor's sandbox (RLS limits the rows to it). */
export async function listDestinations(): Promise<Destination[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("channels")
    .select("phone_number_id, display_phone, tenant_id, tenants(name, slug)")
    .order("phone_number_id");
  if (error) throw new Error(`Could not load channels: ${error.message}`);
  return channelRows.parse(data ?? []).map((row) => ({
    phoneNumberId: row.phone_number_id,
    displayPhone: row.display_phone,
    tenantId: row.tenant_id,
    name: row.tenants?.name ?? "Unknown business",
    slug: row.tenants?.slug ?? "",
  }));
}
