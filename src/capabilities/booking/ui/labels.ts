// Human labels for values the booking functions return. Unknown values are shown
// verbatim (humanized), never hidden.

export function humanize(value: string): string {
  const text = value.replace(/_/g, " ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

const CHECKS: Record<string, string> = {
  state_version_current: "Request state version is current",
  output_schema: "Model output matches the schema",
  customer_rejection_recorded: "Customer rejection recorded",
  free_text_acceptance: "Free text never books",
  slot_belongs_to_business: "Slot code exists in this business",
  slot_not_rejected: "Slot not rejected in this request",
  slot_available: "Slot still available",
  server_fallback: "Server fallback",
};
export const checkLabel = (check: string) => CHECKS[check] ?? humanize(check);

const BLOCKED: Record<string, string> = {
  rejected_slot: "the model proposed a slot the customer already turned down in this request",
  invented_slot: "the model proposed a slot code that does not exist",
  foreign_slot: "the model proposed a slot that belongs to another business",
  slot_unavailable: "the proposed slot was no longer available when the decision was applied",
  already_offered: "the proposed slot is already the current offer",
};
export const blockedLabel = (blocked: string) => BLOCKED[blocked] ?? humanize(blocked);

const OUTCOMES: Record<string, string> = {
  offer_sent: "Offer sent (the model's slot passed every check)",
  fallback_offer: "Fallback offer (the server chose the slot)",
  handed_off: "Handed off to staff",
  confirmation_requested: "Asked the customer to confirm with the button",
  clarification_requested: "Asked the customer to clarify",
  no_slots_left: "No eligible slots left; request closed",
  stale_state: "Stale state; decision refused",
  confirmed: "Booking confirmed",
};
export const outcomeLabel = (outcome: string) => OUTCOMES[outcome] ?? humanize(outcome);

const PREPARE: Record<string, string> = {
  booking_disabled: "Booking is not enabled for this business, so no booking turn ran.",
  already_processed:
    "This message already went through the booking flow. Nothing ran a second time.",
  not_refreshable: "The request could not be refreshed for a retry.",
  request_closed: "The booking request is closed, so no booking turn ran.",
};
export const prepareLabel = (status: string) => PREPARE[status] ?? humanize(status);

const EVENTS: Record<string, string> = {
  text: "Free text",
  button_reject: "Tapped “Another time”",
  button_accept: "Tapped “Confirm”",
};
export const eventLabel = (type: string) => EVENTS[type] ?? humanize(type);

export const DECISIONS: Record<string, string> = {
  routed: "Routed",
  duplicate: "Duplicate",
  rejected_unknown_destination: "Rejected: unknown destination",
  rejected_invalid_payload: "Rejected: invalid payload",
  rejected_signature: "Rejected: bad signature",
};
export const decisionLabel = (decision: string) => DECISIONS[decision] ?? humanize(decision);
