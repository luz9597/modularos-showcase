// Simulator and AI Safety Lab entry point. Authenticated by the caller's JWT (JWT
// verification on). The sandbox is derived from that JWT inside the database, never from
// the request body. Messages go through the same parser and ingestion core as the real
// webhook; only the signature check is replaced by the session.
import { z } from "zod";
import { adminClient, bookingRpc, json, rpc, RpcError, userClient } from "../_shared/db.ts";
import { buildPayload, parseWebhook } from "../_shared/whatsapp.ts";
import { type ModelProvider, runBookingTurn, simulatedModel, type TurnTrace } from "../_shared/booking.ts";
import { runScenario, SCENARIO_IDS, type SendInput } from "../_shared/scenarios.ts";
import { liveModel } from "../_shared/openai.ts";

const ALLOWED_ORIGINS = (Deno.env.get("ALLOWED_ORIGINS") ?? "*").split(",").map((s) => s.trim());

const digits = z.string().regex(/^[0-9]{6,20}$/);
const request = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("message"),
    phone_number_id: digits,
    from: digits,
    profile_name: z.string().max(80).optional(),
    text: z.string().max(1000).optional(),
    reply: z.object({ id: z.string().max(200), title: z.string().max(40) }).optional(),
    wamid: z.string().regex(/^[A-Za-z0-9._:-]{4,120}$/).optional(),
    // Which model the visitor asked for. "live" is honoured only when configured and in budget.
    model: z.enum(["simulated", "live"]).optional(),
  }),
  z.object({ kind: z.literal("status") }),
  z.object({
    kind: z.literal("scenario"),
    scenario: z.enum(SCENARIO_IDS),
    tenant_slug: z.string().regex(/^[a-z0-9-]{2,40}$/),
  }),
]);

function cors(req: Request): Record<string, string> {
  const origin = req.headers.get("origin") ?? "";
  const allow = ALLOWED_ORIGINS.includes("*") ? "*" : ALLOWED_ORIGINS.includes(origin) ? origin : "null";
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    Vary: "Origin",
  };
}

/** The live model, when this deployment has one configured. Never a default model name. */
function configuredLiveModel(): ModelProvider | null {
  const apiKey = Deno.env.get("OPENAI_API_KEY");
  const model = Deno.env.get("OPENAI_MODEL");
  if (Deno.env.get("LIVE_AI_ENABLED") !== "true" || !apiKey || !model) return null;
  return liveModel({ apiKey, model });
}

type ModelNote = "live_not_configured" | "live_budget_exhausted" | null;

function randomCustomer(): string {
  const n = crypto.getRandomValues(new Uint32Array(2));
  return `5599${String(n[0] % 10_000).padStart(4, "0")}${String(n[1] % 10_000).padStart(4, "0")}`;
}

Deno.serve(async (req) => {
  const headers = cors(req);
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405, headers);

  const authorization = req.headers.get("authorization");
  if (!authorization) return json({ error: "sign in first" }, 401, headers);

  let input: z.infer<typeof request>;
  try {
    input = request.parse(await req.json());
  } catch {
    return json({ error: "invalid request" }, 400, headers);
  }

  if (input.kind === "status") {
    const live = configuredLiveModel();
    return json({ live_available: live !== null, live_model: live?.model ?? null }, 200, headers);
  }

  const user = userClient(authorization);
  const admin = adminClient();
  const booking = bookingRpc(admin);

  // One customer message through parser, routing and (if routed) the booking turn.
  const send = async (
    phoneNumberId: string,
    from: string,
    msg: SendInput & { profileName?: string; wantLive?: boolean },
  ) => {
    const payload = buildPayload({
      phoneNumberId,
      from,
      profileName: msg.profileName,
      wamid: msg.wamid ?? `wamid.sim.${crypto.randomUUID()}`,
      text: msg.text,
      reply: msg.reply,
    });
    const parsed = parseWebhook(payload);
    if (!parsed.ok || parsed.messages.length !== 1) throw new RpcError("22023", "simulated payload did not parse");
    const routing = await rpc<{ decision: string; message_id?: string; tenant_id?: string }>(
      user, "simulate_inbound", { p_msg: parsed.messages[0] },
    );
    let trace: TurnTrace | undefined;
    let modelNote: ModelNote = null;
    if (routing.decision === "routed" && routing.message_id) {
      let provider: ModelProvider = msg.provider ?? simulatedModel;
      if (!msg.provider && msg.wantLive) {
        const live = configuredLiveModel();
        if (!live) modelNote = "live_not_configured";
        else if (!(await rpc<boolean>(admin, "claim_live_ai_call", { p_message_id: routing.message_id }))) {
          modelNote = "live_budget_exhausted";
        } else provider = live;
      }
      trace = await runBookingTurn(booking, routing.message_id, provider, { afterPrepare: msg.afterPrepare });
    }
    return { ...routing, payload, normalized: parsed.messages[0], booking: trace, model_note: modelNote };
  };

  try {
    if (input.kind === "message") {
      const result = await send(input.phone_number_id, input.from, {
        text: input.text,
        reply: input.reply,
        wamid: input.wamid,
        profileName: input.profile_name,
        wantLive: input.model === "live",
      });
      return json(result, 200, headers);
    }

    // Scenario: resolve the business inside the caller's sandbox (RLS limits what is visible).
    const { data: tenant, error } = await user
      .from("tenants")
      .select("id, slug, channels(phone_number_id)")
      .eq("slug", input.tenant_slug)
      .maybeSingle();
    if (error || !tenant) return json({ error: "unknown business" }, 404, headers);
    const phone = (tenant.channels as { phone_number_id: string }[])[0]?.phone_number_id;
    if (!phone) return json({ error: "business has no channel" }, 409, headers);
    const customer = randomCustomer();

    const steps = await runScenario(input.scenario, {
      send: (msg) => send(phone, customer, { ...msg, profileName: "Lab customer" }),
      rerunTurn: (messageId) => runBookingTurn(booking, messageId, simulatedModel),
      withdrawSlot: async (code) => {
        await rpc(user, "withdraw_slot", { p_tenant_id: tenant.id, p_code: code });
      },
      rejectAllOpenSlots: async (requestId) => {
        const { data: own } = await user.from("booking_requests").select("id").eq("id", requestId).maybeSingle();
        if (!own) throw new RpcError("42501", "not your booking request");
        const { data: slots } = await user.from("slots").select("id").eq("tenant_id", tenant.id).eq("status", "open");
        for (const s of slots ?? []) await rpc(admin, "record_rejection", { p_request_id: requestId, p_slot_id: s.id });
        return slots?.length ?? 0;
      },
      foreignSlotCode: async () => {
        const { data } = await user.from("slots").select("code").neq("tenant_id", tenant.id).limit(1).single();
        if (!data) throw new RpcError("22023", "no other business in this sandbox");
        return data.code as string;
      },
    });
    return json({ scenario: input.scenario, tenant: tenant.slug, customer, steps }, 200, headers);
  } catch (e) {
    if (e instanceof RpcError) {
      const status = e.code === "MO010" ? 429 : e.code === "42501" ? 403 : 400;
      return json({ error: e.message, code: e.code }, status, headers);
    }
    console.error("demo-inbound failed", e instanceof Error ? e.message : e);
    return json({ error: "internal error" }, 500, headers);
  }
});
