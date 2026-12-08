// WhatsApp Cloud API webhook handling. Runtime-neutral (Web APIs only) so the same file
// runs in Deno Edge Functions and in Vitest.
import { z } from "zod";

const textMessage = z.object({
  from: z.string(),
  id: z.string(),
  timestamp: z.string().optional(),
  type: z.literal("text"),
  text: z.object({ body: z.string() }),
});

const buttonReplyMessage = z.object({
  from: z.string(),
  id: z.string(),
  timestamp: z.string().optional(),
  type: z.literal("interactive"),
  interactive: z.object({
    type: z.literal("button_reply"),
    button_reply: z.object({ id: z.string(), title: z.string() }),
  }),
});

const otherMessage = z.object({
  from: z.string(),
  id: z.string(),
  timestamp: z.string().optional(),
  type: z.string(),
});

const changeValue = z.object({
  messaging_product: z.literal("whatsapp"),
  metadata: z.object({
    display_phone_number: z.string(),
    phone_number_id: z.string(),
  }),
  contacts: z.array(z.object({ wa_id: z.string(), profile: z.object({ name: z.string() }).optional() })).optional(),
  messages: z.array(z.union([textMessage, buttonReplyMessage, otherMessage])).optional(),
  statuses: z.array(z.unknown()).optional(),
});

export const webhookPayload = z.object({
  object: z.literal("whatsapp_business_account"),
  entry: z.array(
    z.object({
      id: z.string(),
      changes: z.array(z.object({ field: z.string(), value: z.unknown() })),
    }),
  ),
});

export type WebhookPayload = z.infer<typeof webhookPayload>;

/** The shape the database ingestion function accepts. */
export interface NormalizedMessage {
  phone_number_id: string;
  wamid: string;
  from: string;
  profile_name?: string;
  timestamp?: string;
  type: "text" | "button_reply" | "unsupported";
  text?: string;
  reply_id?: string;
  reply_title?: string;
}

export type ParseResult =
  | { ok: true; messages: NormalizedMessage[]; statuses: number }
  | { ok: false; error: string };

/** Parses a webhook body into normalized inbound messages. Never throws. */
export function parseWebhook(body: unknown): ParseResult {
  const parsed = webhookPayload.safeParse(body);
  if (!parsed.success) return { ok: false, error: "not a WhatsApp Business webhook payload" };

  const messages: NormalizedMessage[] = [];
  let statuses = 0;
  for (const entry of parsed.data.entry) {
    for (const change of entry.changes) {
      if (change.field !== "messages") continue;
      const value = changeValue.safeParse(change.value);
      if (!value.success) return { ok: false, error: "malformed change value" };
      const { metadata, contacts = [], messages: incoming = [], statuses: st = [] } = value.data;
      statuses += st.length;
      for (const m of incoming) {
        const base = {
          phone_number_id: metadata.phone_number_id,
          wamid: m.id,
          from: m.from,
          profile_name: contacts.find((c) => c.wa_id === m.from)?.profile?.name,
          timestamp: m.timestamp,
        };
        const asText = textMessage.safeParse(m);
        const asButton = buttonReplyMessage.safeParse(m);
        if (asText.success) {
          messages.push({ ...base, type: "text", text: asText.data.text.body });
        } else if (asButton.success) {
          const reply = asButton.data.interactive.button_reply;
          messages.push({ ...base, type: "button_reply", reply_id: reply.id, reply_title: reply.title });
        } else {
          messages.push({ ...base, type: "unsupported" });
        }
      }
    }
  }
  return { ok: true, messages, statuses };
}

function toHex(buffer: ArrayBuffer): string {
  return Array.from(new Uint8Array(buffer), (b) => b.toString(16).padStart(2, "0")).join("");
}

function constantTimeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

/** HMAC-SHA256 of the raw body with the app secret, hex encoded. */
export async function signBody(rawBody: string, appSecret: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(appSecret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return toHex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(rawBody)));
}

/** Verifies the X-Hub-Signature-256 header ("sha256=<hex>") over the exact raw body. */
export async function verifySignature(
  rawBody: string,
  header: string | null,
  appSecret: string | undefined,
): Promise<boolean> {
  if (!appSecret || !header?.startsWith("sha256=")) return false;
  const expected = await signBody(rawBody, appSecret);
  return constantTimeEqual(header.slice("sha256=".length).toLowerCase(), expected);
}

/** Builds a Cloud API shaped payload for the simulator, so it goes through the same parser. */
export function buildPayload(input: {
  phoneNumberId: string;
  displayPhone?: string;
  from: string;
  profileName?: string;
  wamid: string;
  text?: string;
  reply?: { id: string; title: string };
  timestamp?: number;
}): WebhookPayload {
  const message = input.reply
    ? {
        from: input.from,
        id: input.wamid,
        timestamp: String(input.timestamp ?? Math.floor(Date.now() / 1000)),
        type: "interactive",
        interactive: { type: "button_reply", button_reply: input.reply },
      }
    : {
        from: input.from,
        id: input.wamid,
        timestamp: String(input.timestamp ?? Math.floor(Date.now() / 1000)),
        type: "text",
        text: { body: input.text ?? "" },
      };
  return {
    object: "whatsapp_business_account",
    entry: [
      {
        id: "SIMULATED-WABA",
        changes: [
          {
            field: "messages",
            value: {
              messaging_product: "whatsapp",
              metadata: { display_phone_number: input.displayPhone ?? "", phone_number_id: input.phoneNumberId },
              contacts: [{ wa_id: input.from, profile: { name: input.profileName ?? "Demo customer" } }],
              messages: [message],
            },
          },
        ],
      },
    ],
  };
}
