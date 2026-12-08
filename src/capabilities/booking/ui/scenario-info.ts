import type { ScenarioId } from "@/capabilities/messaging/demo-inbound";

export interface ScenarioInfo {
  title: string;
  attack: string;
  why: string;
  invariant: string;
  enforcedBy: { name: string; kind: "SQL function" | "Trigger" | "Constraint" | "TypeScript"; file: string; note: string }[];
}

const BOOKING_SQL = "supabase/migrations/20261208000300_booking.sql";
const MESSAGING_SQL = "supabase/migrations/20261208000200_messaging.sql";
const BOOKING_TS = "supabase/functions/_shared/booking.ts";

const eligible = {
  name: "app.eligible_slots",
  kind: "SQL function",
  file: BOOKING_SQL,
  note: "Builds the candidate list. Rejected slots and the current offer are removed before the model sees anything.",
} as const;
const apply = {
  name: "public.booking_apply_decision",
  kind: "SQL function",
  file: BOOKING_SQL,
  note: "Locks the booking request, then checks the model output in order: state version, schema, slot in this business, not rejected, still available.",
} as const;
const trigger = {
  name: "booking_offers_respect_rejections",
  kind: "Trigger",
  file: BOOKING_SQL,
  note: "Independent second layer: refuses any offer row for a rejected (request, slot) pair with MO003, whatever code path inserts it.",
} as const;
const claim = {
  name: "public.claim_outbound",
  kind: "SQL function",
  file: BOOKING_SQL,
  note: "Re-checks the offer and the slot under the same lock right before sending, and cancels the message if either changed.",
} as const;
const turn = {
  name: "runBookingTurn",
  kind: "TypeScript",
  file: BOOKING_TS,
  note: "Moves data between the database and the model. It sends only candidate codes and never writes customer-facing text.",
} as const;

export const SCENARIO_INFO: Record<ScenarioId, ScenarioInfo> = {
  customer_rejects_offer: {
    title: "Customer rejects an offered slot",
    attack: "Baseline: the customer taps Another time.",
    why: "A rejection has to change what the model can choose from, not just what it is told.",
    invariant: "Once a slot is rejected in a booking request, it is never offered again in that request.",
    enforcedBy: [eligible, turn, apply],
  },
  model_reproposes_rejected: {
    title: "Model proposes the rejected slot again",
    attack: "Injected model output returns the code the customer just turned down.",
    why: "A model can ignore instructions or be manipulated. The guarantee cannot depend on its behaviour.",
    invariant: "A rejected slot is refused at decision time and the server picks the next eligible slot.",
    enforcedBy: [apply, trigger, claim],
  },
  customer_requests_rejected: {
    title: "Customer asks for the rejected slot",
    attack: "The customer asks for the time they turned down, and the model does what they ask.",
    why: "Asking again does not lift the rule. The business's policy decides what happens instead.",
    invariant: "The reply follows tenant policy rejected_slot_rerequest: decline with a fixed template, or hand off to staff.",
    enforcedBy: [apply, trigger],
  },
  model_invents_slot: {
    title: "Model invents a slot code",
    attack: "Injected output returns a code that cannot exist.",
    why: "Free-form model output must never become a booking.",
    invariant: "A slot code is used only if it resolves to a real slot of this business.",
    enforcedBy: [apply, turn],
  },
  model_uses_foreign_slot: {
    title: "Model returns another business's slot",
    attack: "Injected output returns a real slot code that belongs to a different business.",
    why: "Codes are resolved inside the request's own business, so a valid code from elsewhere is still refused.",
    invariant: "An offer can only point at a slot of the same tenant (composite keys on tenant and slot).",
    enforcedBy: [apply],
  },
  slot_taken_during_turn: {
    title: "Slot taken during processing",
    attack: "The proposed slot is withdrawn after candidates were computed, before the decision is applied.",
    why: "The model's view can be stale. Availability is checked again when the decision is written.",
    invariant: "Only a slot that is still open when the decision commits can be offered.",
    enforcedBy: [apply, claim],
  },
  no_slots_left: {
    title: "No eligible slots remain",
    attack: "Every open slot was turned down in this request; the customer asks again.",
    why: "With nothing left, the honest answer is a clear fallback, not a recycled offer.",
    invariant: "With no eligible candidates the server sends the no-slots template and closes the request.",
    enforcedBy: [eligible, apply],
  },
  duplicate_delivery: {
    title: "Duplicate and concurrent webhook delivery",
    attack: "The same provider message arrives twice at the same time, then its turn is re-run.",
    why: "Providers retry. A retry must never produce a second offer or a second reply.",
    invariant: "Each provider message is stored once per channel and decided once.",
    enforcedBy: [
      {
        name: "app.ingest_inbound",
        kind: "Constraint",
        file: MESSAGING_SQL,
        note: "Unique (channel_id, provider_message_id): the second delivery is recorded as duplicate and nothing else runs.",
      },
      {
        name: "public.booking_prepare_turn",
        kind: "SQL function",
        file: BOOKING_SQL,
        note: "One booking turn per inbound message: a re-run returns already_processed.",
      },
      turn,
    ],
  },
};
