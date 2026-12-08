// Client for the demo-inbound Edge Function (simulator and AI Safety Lab).
// Types come from the shared Edge Function code so the UI and the function cannot drift.
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";

import type { TurnTrace } from "../../../supabase/functions/_shared/booking.ts";
import type {
  ScenarioId,
  StepResult,
} from "../../../supabase/functions/_shared/scenarios.ts";
import type { NormalizedMessage } from "../../../supabase/functions/_shared/whatsapp.ts";

export type { NormalizedMessage, ScenarioId, StepResult, TurnTrace };

export type RoutingDecision =
  | "routed"
  | "duplicate"
  | "rejected_unknown_destination"
  | "rejected_invalid_payload";

export interface MessageRequest {
  kind: "message";
  phone_number_id: string;
  from: string;
  text?: string;
  reply?: { id: string; title: string };
  wamid?: string;
  profile_name?: string;
  /** "live" is honoured only when the deployment has a live model and budget left. */
  model?: "simulated" | "live";
}

export interface MessageResult {
  decision: RoutingDecision;
  tenant_id?: string;
  message_id?: string;
  conversation_id?: string;
  phone_number_id?: string;
  payload: unknown;
  normalized: NormalizedMessage;
  booking?: TurnTrace;
  /** Why a live request was answered by the simulated model, if it was. */
  model_note?: "live_not_configured" | "live_budget_exhausted" | null;
}

export interface ScenarioResult {
  scenario: ScenarioId;
  tenant: string;
  customer: string;
  steps: (StepResult & {
    routing: StepResult["routing"] & { payload?: unknown; normalized?: NormalizedMessage };
  })[];
}

/** Kept in the same order as SCENARIO_IDS in supabase/functions/_shared/scenarios.ts. */
export const SCENARIOS = [
  "customer_rejects_offer",
  "model_reproposes_rejected",
  "customer_requests_rejected",
  "model_invents_slot",
  "model_uses_foreign_slot",
  "slot_taken_during_turn",
  "no_slots_left",
  "duplicate_delivery",
] as const satisfies readonly ScenarioId[];

// Compile-time check that the list above covers every scenario id.
type Missing = Exclude<ScenarioId, (typeof SCENARIOS)[number]>;
const everyScenarioListed: [Missing] extends [never] ? true : Missing = true;
void everyScenarioListed;

// Shape checks at the boundary. Nested traces are typed by the shared code above.
const messageResult = z
  .object({
    decision: z.enum([
      "routed",
      "duplicate",
      "rejected_unknown_destination",
      "rejected_invalid_payload",
    ]),
    payload: z.unknown(),
    normalized: z.object({ wamid: z.string(), from: z.string() }).passthrough(),
  })
  .passthrough();

const scenarioResult = z
  .object({
    scenario: z.string(),
    tenant: z.string(),
    customer: z.string(),
    steps: z.array(
      z.object({ label: z.string(), routing: z.object({ decision: z.string() }).passthrough() }).passthrough(),
    ),
  })
  .passthrough();

export class DemoInboundError extends Error {
  constructor(
    message: string,
    readonly status: number | null,
    readonly code: string | null,
  ) {
    super(message);
  }
}

async function invoke(supabase: SupabaseClient, body: Record<string, unknown>): Promise<unknown> {
  const { data, error } = await supabase.functions.invoke("demo-inbound", { body });
  if (!error) return data;
  const response = (error as { context?: unknown }).context;
  if (response instanceof Response) {
    let detail: { error?: string; code?: string } = {};
    try {
      detail = (await response.json()) as typeof detail;
    } catch {
      // Not JSON; fall through to the generic message.
    }
    const message =
      detail.code === "MO010"
        ? "Rate limit or sandbox quota reached. Wait a minute and try again."
        : (detail.error ?? `Request failed with status ${response.status}`);
    throw new DemoInboundError(message, response.status, detail.code ?? null);
  }
  throw new DemoInboundError(error.message, null, null);
}

export async function sendSimulatedMessage(
  supabase: SupabaseClient,
  request: MessageRequest,
): Promise<MessageResult> {
  const data = await invoke(supabase, { ...request });
  return messageResult.parse(data) as unknown as MessageResult;
}

export async function runScenario(
  supabase: SupabaseClient,
  scenario: ScenarioId,
  tenantSlug: string,
): Promise<ScenarioResult> {
  const data = await invoke(supabase, { kind: "scenario", scenario, tenant_slug: tenantSlug });
  return scenarioResult.parse(data) as unknown as ScenarioResult;
}

const liveStatus = z.object({ live_available: z.boolean(), live_model: z.string().nullable() });
export type LiveModelStatus = z.infer<typeof liveStatus>;

/** Whether this deployment has a live model configured. Never assumed. */
export async function liveModelStatus(supabase: SupabaseClient): Promise<LiveModelStatus> {
  return liveStatus.parse(await invoke(supabase, { kind: "status" }));
}

/** The number the simulator offers as "not registered". No channel uses it. */
export const UNKNOWN_PHONE_NUMBER_ID = "100000000009999";
