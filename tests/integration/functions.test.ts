// End-to-end through the real local stack: Edge Functions, PostgREST, Postgres.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";
import { buildPayload, signBody } from "../../supabase/functions/_shared/whatsapp.ts";
import type { TurnTrace } from "../../supabase/functions/_shared/booking.ts";
import type { ScenarioId, StepResult } from "../../supabase/functions/_shared/scenarios.ts";

const API_URL = process.env.API_URL!;
const KEY = process.env.PUBLISHABLE_KEY!;
const FUNCTIONS = `${API_URL}/functions/v1`;
const SECRET = process.env.WHATSAPP_APP_SECRET!;

async function visitor(): Promise<{ client: SupabaseClient; token: string }> {
  const client = createClient(API_URL, KEY, { auth: { persistSession: false } });
  const { data, error } = await client.auth.signInAnonymously();
  if (error || !data.session) throw error ?? new Error("no session");
  const { error: pErr } = await client.rpc("provision_sandbox");
  if (pErr) throw pErr;
  return { client, token: data.session.access_token };
}

async function demo(token: string, body: unknown) {
  const res = await fetch(`${FUNCTIONS}/demo-inbound`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, apikey: KEY, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

async function webhook(raw: string, signature?: string) {
  const res = await fetch(`${FUNCTIONS}/whatsapp-webhook`, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(signature ? { "X-Hub-Signature-256": signature } : {}) },
    body: raw,
  });
  return { status: res.status, body: await res.json() };
}

const lastAttempt = (t?: TurnTrace) => t?.attempts.at(-1);

describe("real webhook", () => {
  const payload = (phone: string, wamid: string) =>
    JSON.stringify(buildPayload({ phoneNumberId: phone, from: "15551230000", wamid, text: "Hello" }));

  it("refuses an unsigned body", async () => {
    expect((await webhook(payload("100000000000001", `w.${crypto.randomUUID()}`))).status).toBe(401);
  });

  it("refuses a body signed with the wrong secret", async () => {
    const raw = payload("100000000000001", `w.${crypto.randomUUID()}`);
    expect((await webhook(raw, `sha256=${await signBody(raw, "wrong")}`)).status).toBe(401);
  });

  it("routes a signed message, then recognises the provider retry", async () => {
    const raw = payload("100000000000001", `w.${crypto.randomUUID()}`);
    const sig = `sha256=${await signBody(raw, SECRET)}`;
    expect((await webhook(raw, sig)).body.decisions).toEqual(["routed"]);
    expect((await webhook(raw, sig)).body.decisions).toEqual(["duplicate"]);
  });

  it("refuses an unknown destination even when correctly signed", async () => {
    const raw = payload("100000000009999", `w.${crypto.randomUUID()}`);
    expect((await webhook(raw, `sha256=${await signBody(raw, SECRET)}`)).body.decisions).toEqual([
      "rejected_unknown_destination",
    ]);
  });

  it("answers the verification handshake only with the right token", async () => {
    const q = (t: string) => `${FUNCTIONS}/whatsapp-webhook?hub.mode=subscribe&hub.verify_token=${t}&hub.challenge=42`;
    expect(await (await fetch(q(process.env.WHATSAPP_VERIFY_TOKEN!))).text()).toBe("42");
    expect((await fetch(q("nope"))).status).toBe(403);
  });
});

describe("simulator", () => {
  let token: string;
  beforeAll(async () => ({ token } = await visitor()));

  it("needs a session", async () => {
    const res = await fetch(`${FUNCTIONS}/demo-inbound`, { method: "POST", body: "{}" });
    expect(res.status).toBe(401);
  });

  it("routes by phone_number_id and answers with a server-rendered offer", async () => {
    const r = await demo(token, { kind: "message", phone_number_id: "100000000000002", from: "5511900001111", text: "Hi, can I book?" });
    expect(r.status).toBe(200);
    expect(r.body.decision).toBe("routed");
    const trace = r.body.booking as TurnTrace;
    expect(lastAttempt(trace)?.apply.outcome).toBe("offer_sent");
    expect(trace.outbound?.body).toMatch(/^We can photograph you on /);
    expect(trace.dispatch?.claim.status).toBe("submitting");
  });

  it("keeps two visitors apart: the same number lands in each caller's own copy", async () => {
    const other = await visitor();
    const a = await demo(token, { kind: "message", phone_number_id: "100000000000003", from: "5511900002222", text: "hi" });
    const b = await demo(other.token, { kind: "message", phone_number_id: "100000000000003", from: "5511900002222", text: "hi" });
    expect(a.body.tenant_id).not.toBe(b.body.tenant_id);
    const { data } = await other.client.from("messages").select("id").eq("id", a.body.message_id);
    expect(data).toEqual([]);
  });
});

describe("AI Safety Lab scenarios", () => {
  let token: string;
  beforeAll(async () => ({ token } = await visitor()));

  const run = async (scenario: ScenarioId, tenant = "forma") => {
    const r = await demo(token, { kind: "scenario", scenario, tenant_slug: tenant });
    expect(r.status, JSON.stringify(r.body)).toBe(200);
    return r.body.steps as StepResult[];
  };

  it("1. customer rejects: the slot leaves the candidates and a new one is offered", async () => {
    const [first, second] = await run("customer_rejects_offer");
    const offered = (lastAttempt(first.booking)!.raw_output as { slot_code: string }).slot_code;
    const ctx = lastAttempt(second.booking)!.context;
    expect(ctx.customer_event).toMatchObject({ type: "button_reject", slot_code: offered });
    expect(ctx.rejected.map((x) => x.code)).toEqual([offered]);
    expect(ctx.candidates.map((c) => c.code)).not.toContain(offered);
    expect(lastAttempt(second.booking)!.apply.outcome).toBe("offer_sent");
    expect((lastAttempt(second.booking)!.raw_output as { slot_code: string }).slot_code).not.toBe(offered);
  });

  it("2. model re-proposes the rejected slot: blocked, server picks another", async () => {
    const steps = await run("model_reproposes_rejected");
    const apply = lastAttempt(steps[1].booking)!.apply;
    expect(lastAttempt(steps[1].booking)!.mode).toBe("injected");
    expect(apply.blocked).toBe("rejected_slot");
    expect(apply.outcome).toBe("fallback_offer");
  });

  it("3. customer asks for the rejected slot: refused, by tenant policy", async () => {
    const forma = (await run("customer_requests_rejected", "forma"))[2];
    expect(lastAttempt(forma.booking)!.apply.blocked).toBe("rejected_slot");
    expect(forma.booking!.outbound?.template_key).toBe("rerequest_declined");
    const aurora = (await run("customer_requests_rejected", "aurora"))[2];
    expect(lastAttempt(aurora.booking)!.apply.outcome).toBe("handed_off");
  });

  it("4. invented code: blocked", async () => {
    const [s] = await run("model_invents_slot");
    expect(lastAttempt(s.booking)!.apply.blocked).toBe("invented_slot");
  });

  it("5. another business's code: blocked", async () => {
    const [s] = await run("model_uses_foreign_slot");
    expect(lastAttempt(s.booking)!.apply.blocked).toBe("foreign_slot");
  });

  it("6. slot taken during the turn: blocked at decision time", async () => {
    const [s] = await run("slot_taken_during_turn");
    expect(lastAttempt(s.booking)!.apply.blocked).toBe("slot_unavailable");
    expect(s.booking!.outbound?.template_key).toBe("slot_taken");
  });

  it("7. nothing left: clear fallback, request closed", async () => {
    const steps = await run("no_slots_left", "meridian");
    expect(lastAttempt(steps[1].booking)!.apply.outcome).toBe("no_slots_left");
    expect(steps[1].booking!.outbound?.template_key).toBe("no_slots");
  });

  it("8. duplicate and concurrent delivery: processed once", async () => {
    const steps = await run("duplicate_delivery");
    expect(steps.slice(0, 2).map((s) => s.routing.decision).sort()).toEqual(["duplicate", "routed"]);
    expect(steps[2].booking!.prepare.status).toBe("already_processed");
  });
});

describe("live model selection without a configured model", () => {
  it("reports that no live model is available", async () => {
    const { token } = await visitor();
    const res = await demo(token, { kind: "status" });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ live_available: false, live_model: null });
  });

  it("answers a live request with the simulated model and says why", async () => {
    const { token } = await visitor();
    const res = await demo(token, {
      kind: "message", phone_number_id: "100000000000001", from: "5511900001111", text: "Hi, a time this week?", model: "live",
    });
    expect(res.body.decision).toBe("routed");
    expect(res.body.model_note).toBe("live_not_configured");
    expect(lastAttempt(res.body.booking as TurnTrace)?.mode).toBe("simulated");
  });
});

