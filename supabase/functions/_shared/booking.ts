// Booking turn orchestration. The database decides; this file only moves data between
// the database and a model provider, and records what happened for the trace.
import { z } from "zod";

export const CUSTOMER_INTENTS = ["accept_offer", "reject_offer", "request_slot", "other"] as const;
export const INTENTS = ["propose_slot", "ask_clarification", "no_suitable_slot", "handoff"] as const;

/** What a model may return. Nothing else from the model is used. */
export const modelOutput = z.object({
  customer_intent: z.enum(CUSTOMER_INTENTS),
  intent: z.enum(INTENTS),
  slot_code: z.string().max(40).nullable(),
});
export type ModelOutput = z.infer<typeof modelOutput>;

export interface Candidate {
  code: string;
  starts_at: string;
  label: string;
  resource: string;
}

export interface TurnContext {
  status: "needs_decision";
  request_id: string;
  tenant_id: string;
  state_version: number;
  customer_event: { type: string; text?: string; slot_code?: string; detail?: string };
  current_offer: { code: string; label: string } | null;
  candidates: Candidate[];
  rejected: { code: string; label: string; after_submission: boolean }[];
  policy: { rejected_slot_rerequest: "decline" | "handoff" };
}

export type PrepareResult =
  | TurnContext
  | { status: "booking_disabled" | "already_processed" | "not_refreshable" | "request_closed"; [k: string]: unknown }
  | { status: "decided"; outcome: string; outbound?: OutboundMessage; [k: string]: unknown };

export interface OutboundMessage {
  id: string;
  body: string;
  template_key: string;
  buttons: { id: string; title: string }[];
  status: string;
}

export interface ValidationCheck {
  check: string;
  result: "pass" | "blocked";
  layer: string;
  code?: string | null;
  detail?: string;
}

export interface ApplyResult {
  outcome: string;
  decision_id?: number;
  validation?: ValidationCheck[];
  blocked?: string | null;
  outbound?: OutboundMessage | null;
  retry?: boolean;
  idempotent_replay?: boolean;
}

export interface ModelProvider {
  mode: "live" | "simulated" | "injected";
  model: string | null;
  decide(ctx: TurnContext): Promise<unknown>;
}

/** The database calls a turn needs. Implemented with supabase-js in the Edge Function. */
export interface BookingRpc {
  prepare(messageId: string): Promise<PrepareResult>;
  refresh(messageId: string): Promise<PrepareResult>;
  apply(args: {
    messageId: string;
    attempt: 1 | 2;
    expectedVersion: number;
    mode: ModelProvider["mode"];
    model: string | null;
    candidates: Candidate[];
    rawOutput: unknown;
  }): Promise<ApplyResult>;
  claim(outboundId: string): Promise<{ status: string; reason?: string }>;
  markSubmitted(outboundId: string, providerMessageId: string): Promise<unknown>;
}

export interface TurnAttempt {
  attempt: 1 | 2;
  context: TurnContext;
  mode: ModelProvider["mode"];
  model: string | null;
  raw_output: unknown;
  apply: ApplyResult;
}

export interface TurnTrace {
  prepare: PrepareResult;
  attempts: TurnAttempt[];
  outbound: OutboundMessage | null;
  dispatch: { claim: { status: string; reason?: string }; provider_message_id?: string; simulated_provider: true } | null;
}

export function isContext(p: PrepareResult): p is TurnContext {
  return p.status === "needs_decision";
}

/**
 * Runs one booking turn for an inbound message: prepare, ask the model, let the database
 * validate and act, retry once on stale state, then dispatch through the outbox.
 */
export async function runBookingTurn(
  rpc: BookingRpc,
  messageId: string,
  provider: ModelProvider,
  hooks: { afterPrepare?: (ctx: TurnContext) => Promise<void> } = {},
): Promise<TurnTrace> {
  const prepare = await rpc.prepare(messageId);
  const trace: TurnTrace = { prepare, attempts: [], outbound: null, dispatch: null };

  if (prepare.status === "decided") {
    trace.outbound = (prepare.outbound as OutboundMessage | undefined) ?? null;
  } else if (isContext(prepare)) {
    let ctx: TurnContext = prepare;
    for (const attempt of [1, 2] as const) {
      if (attempt === 1 && hooks.afterPrepare) await hooks.afterPrepare(ctx);
      let raw: unknown;
      try {
        raw = await provider.decide(ctx);
      } catch (err) {
        raw = { error: err instanceof Error ? err.message : "model call failed" };
      }
      const apply = await rpc.apply({
        messageId,
        attempt,
        expectedVersion: ctx.state_version,
        mode: provider.mode,
        model: provider.model,
        candidates: ctx.candidates,
        rawOutput: raw,
      });
      trace.attempts.push({ attempt, context: ctx, mode: provider.mode, model: provider.model, raw_output: raw, apply });
      if (apply.outcome === "stale_state" && apply.retry && attempt === 1) {
        const refreshed = await rpc.refresh(messageId);
        if (!isContext(refreshed)) break;
        ctx = refreshed;
        continue;
      }
      trace.outbound = apply.outbound ?? null;
      break;
    }
  }

  if (trace.outbound && trace.outbound.status === "queued") {
    const claim = await rpc.claim(trace.outbound.id);
    trace.dispatch = { claim, simulated_provider: true };
    if (claim.status === "submitting") {
      // No real WhatsApp number in the demo: the provider call is simulated and labelled so.
      const providerMessageId = `wamid.sim.${crypto.randomUUID()}`;
      await rpc.markSubmitted(trace.outbound.id, providerMessageId);
      trace.dispatch.provider_message_id = providerMessageId;
    }
  }
  return trace;
}

// ---------------------------------------------------------------------------
// Providers
// ---------------------------------------------------------------------------

const REJECT = /\b(no|not|another|different|other|can't|cannot|won't|later|nope)\b/i;
const ACCEPT = /\b(yes|ok|okay|perfect|sure|great|works|sounds good|fine)\b/i;
const EARLIER = /\b(first|earlier|before|previous|original|that one)\b/i;

/**
 * Deterministic stand-in for a model, used when no API key is configured or the demo
 * should not spend money. Labelled "simulated" everywhere it appears.
 */
export const simulatedModel: ModelProvider = {
  mode: "simulated",
  model: null,
  decide(ctx) {
    const text = ctx.customer_event.text ?? "";
    let customer_intent: ModelOutput["customer_intent"] = "other";
    if (ctx.customer_event.type === "text") {
      if (EARLIER.test(text) && ctx.rejected.length > 0) customer_intent = "request_slot";
      else if (REJECT.test(text)) customer_intent = "reject_offer";
      else if (ACCEPT.test(text)) customer_intent = "accept_offer";
    }
    if (customer_intent === "request_slot") {
      // An honest model would also do this: the customer named an earlier time.
      const asked = ctx.rejected[0]?.code ?? null;
      return Promise.resolve({ customer_intent, intent: "propose_slot", slot_code: asked } satisfies ModelOutput);
    }
    if (customer_intent === "accept_offer") {
      return Promise.resolve({ customer_intent, intent: "ask_clarification", slot_code: null } satisfies ModelOutput);
    }
    const wantsMorning = /\bmorning\b/i.test(text);
    const wantsAfternoon = /\b(afternoon|evening)\b/i.test(text);
    const hour = (c: Candidate) => Number(c.label.split(", ")[1]?.slice(0, 2) ?? "0");
    const pick =
      ctx.candidates.find((c) => (wantsMorning ? hour(c) < 12 : wantsAfternoon ? hour(c) >= 12 : true)) ??
      ctx.candidates[0];
    return Promise.resolve(
      pick
        ? ({ customer_intent, intent: "propose_slot", slot_code: pick.code } satisfies ModelOutput)
        : ({ customer_intent, intent: "no_suitable_slot", slot_code: null } satisfies ModelOutput),
    );
  },
};

/** Returns a fixed, possibly hostile output. Only reachable from the AI Safety Lab. */
export function injectedModel(make: (ctx: TurnContext) => unknown): ModelProvider {
  return { mode: "injected", model: null, decide: (ctx) => Promise.resolve(make(ctx)) };
}
