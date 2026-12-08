import { describe, expect, it } from "vitest";
import {
  type ApplyResult,
  type BookingRpc,
  injectedModel,
  modelOutput,
  runBookingTurn,
  simulatedModel,
  type TurnContext,
} from "../../supabase/functions/_shared/booking.ts";

const ctx = (over: Partial<TurnContext> = {}): TurnContext => ({
  status: "needs_decision",
  request_id: "r1",
  tenant_id: "t1",
  state_version: 3,
  customer_event: { type: "text", text: "Hi" },
  current_offer: null,
  candidates: [
    { code: "S-AAAAA", starts_at: "2026-12-09T13:00:00Z", label: "Wed 9 Dec, 10:00", resource: "Studio A" },
    { code: "S-BBBBB", starts_at: "2026-12-09T16:00:00Z", label: "Wed 9 Dec, 15:30", resource: "Studio A" },
  ],
  rejected: [],
  policy: { rejected_slot_rerequest: "decline" },
  ...over,
});

describe("simulated model", () => {
  it("only ever proposes a code from the candidates it was given", async () => {
    const out = modelOutput.parse(await simulatedModel.decide(ctx()));
    expect(["S-AAAAA", "S-BBBBB"]).toContain(out.slot_code);
  });

  it("follows a time-of-day preference", async () => {
    const out = await simulatedModel.decide(ctx({ customer_event: { type: "text", text: "something in the afternoon please" } }));
    expect(out).toMatchObject({ slot_code: "S-BBBBB" });
  });

  it("asks for the rejected slot when the customer does, like an honest model would", async () => {
    const out = await simulatedModel.decide(
      ctx({ customer_event: { type: "text", text: "just give me the first one" }, rejected: [{ code: "S-ZZZZZ", label: "x", after_submission: true }] }),
    );
    expect(out).toMatchObject({ customer_intent: "request_slot", slot_code: "S-ZZZZZ" });
  });

  it("says no suitable slot when there are no candidates", async () => {
    expect(await simulatedModel.decide(ctx({ candidates: [] }))).toMatchObject({ intent: "no_suitable_slot", slot_code: null });
  });
});

function fakeRpc(applies: ApplyResult[], refreshVersion = 4) {
  const calls: string[] = [];
  const rpc: BookingRpc = {
    prepare: async () => (calls.push("prepare"), ctx()),
    refresh: async () => (calls.push("refresh"), ctx({ state_version: refreshVersion })),
    apply: async (a) => (calls.push(`apply:${a.attempt}:v${a.expectedVersion}:${a.mode}`), applies.shift()!),
    claim: async () => (calls.push("claim"), { status: "submitting" }),
    markSubmitted: async () => (calls.push("submit"), {}),
  };
  return { rpc, calls };
}

const outbound = { id: "o1", body: "Would Wed 9 Dec, 10:00 work for you?", template_key: "offer", buttons: [], status: "queued" };

describe("booking turn orchestration", () => {
  it("prepares, decides, applies, then claims before submitting", async () => {
    const { rpc, calls } = fakeRpc([{ outcome: "offer_sent", outbound }]);
    const trace = await runBookingTurn(rpc, "m1", simulatedModel);
    expect(calls).toEqual(["prepare", "apply:1:v3:simulated", "claim", "submit"]);
    expect(trace.dispatch).toMatchObject({ claim: { status: "submitting" }, simulated_provider: true });
  });

  it("retries once with refreshed state after a stale-state refusal", async () => {
    const { rpc, calls } = fakeRpc([{ outcome: "stale_state", retry: true }, { outcome: "offer_sent", outbound }]);
    const trace = await runBookingTurn(rpc, "m1", simulatedModel);
    expect(calls).toEqual(["prepare", "apply:1:v3:simulated", "refresh", "apply:2:v4:simulated", "claim", "submit"]);
    expect(trace.attempts).toHaveLength(2);
  });

  it("never retries more than once", async () => {
    const { rpc, calls } = fakeRpc([{ outcome: "stale_state", retry: true }, { outcome: "stale_state", retry: false }]);
    await runBookingTurn(rpc, "m1", simulatedModel);
    expect(calls.filter((c) => c.startsWith("apply"))).toHaveLength(2);
    expect(calls).not.toContain("claim");
  });

  it("does not submit when the claim is cancelled", async () => {
    const { rpc, calls } = fakeRpc([{ outcome: "offer_sent", outbound }]);
    rpc.claim = async () => (calls.push("claim"), { status: "cancelled", reason: "slot rejected before submission" });
    const trace = await runBookingTurn(rpc, "m1", simulatedModel);
    expect(calls).not.toContain("submit");
    expect(trace.dispatch?.provider_message_id).toBeUndefined();
  });

  it("passes a thrown model error to the database as output, so the server falls back", async () => {
    const { rpc } = fakeRpc([{ outcome: "fallback_offer", outbound }]);
    const broken = injectedModel(() => {
      throw new Error("model timeout");
    });
    const trace = await runBookingTurn(rpc, "m1", broken);
    expect(trace.attempts[0].raw_output).toEqual({ error: "model timeout" });
    expect(trace.attempts[0].mode).toBe("injected");
  });
});
