// Real WhatsApp Cloud API webhook. Authenticated by HMAC only (JWT verification is off for
// this function). There is no bypass: the simulator is a separate function.
import { adminClient, bookingRpc, json, rpc } from "../_shared/db.ts";
import { parseWebhook, verifySignature } from "../_shared/whatsapp.ts";
import { runBookingTurn, simulatedModel } from "../_shared/booking.ts";

const MAX_BODY = 256_000;

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void } | undefined;

Deno.serve(async (req) => {
  const url = new URL(req.url);

  if (req.method === "GET") {
    const ok = url.searchParams.get("hub.mode") === "subscribe" &&
      !!Deno.env.get("WHATSAPP_VERIFY_TOKEN") &&
      url.searchParams.get("hub.verify_token") === Deno.env.get("WHATSAPP_VERIFY_TOKEN");
    const challenge = url.searchParams.get("hub.challenge");
    return ok && challenge ? new Response(challenge) : new Response("forbidden", { status: 403 });
  }
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);

  const raw = await req.text();
  if (raw.length > MAX_BODY) return json({ error: "payload too large" }, 413);

  const admin = adminClient();
  const signed = await verifySignature(raw, req.headers.get("x-hub-signature-256"), Deno.env.get("WHATSAPP_APP_SECRET"));
  if (!signed) {
    await rpc(admin, "record_provider_rejection", {
      p_decision: "rejected_signature",
      p_detail: { reason: "missing or invalid X-Hub-Signature-256" },
    }).catch(() => undefined);
    return json({ error: "invalid signature" }, 401);
  }

  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    body = null;
  }
  const parsed = parseWebhook(body);
  if (!parsed.ok) {
    await rpc(admin, "record_provider_rejection", {
      p_decision: "rejected_invalid_payload",
      p_detail: { reason: parsed.error },
    }).catch(() => undefined);
    // 200 so the provider does not retry a payload that will never parse.
    return json({ received: true });
  }

  const decisions: string[] = [];
  for (const message of parsed.messages) {
    const routing = await rpc<{ decision: string; message_id?: string }>(admin, "ingest_provider_message", {
      p_msg: message,
    });
    decisions.push(routing.decision);
    if (routing.decision === "routed" && routing.message_id) {
      // Answer the provider fast; the booking turn finishes in the background.
      const turn = runBookingTurn(bookingRpc(admin), routing.message_id, simulatedModel).catch((e) =>
        console.error("booking turn failed", e instanceof Error ? e.message : e)
      );
      if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(turn);
      else await turn;
    }
  }
  return json({ received: true, decisions });
});
