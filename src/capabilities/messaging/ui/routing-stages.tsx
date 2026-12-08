import type { MessageResult } from "@/capabilities/messaging/demo-inbound";
import { decisionLabel } from "@/capabilities/booking/ui/labels";
import { PayloadViewer } from "@/components/product/payload-viewer";
import type { TraceStage } from "@/components/product/trace-timeline";

function Code({ children }: { children: React.ReactNode }) {
  return <code className="rounded-sm bg-muted px-1 font-mono text-xs break-all">{children}</code>;
}

function reason(
  result: Pick<MessageResult, "decision" | "normalized">,
  businessName: string | undefined,
): string {
  const phone = result.normalized.phone_number_id;
  switch (result.decision) {
    case "routed":
      return `phone_number_id ${phone} is the registered channel of ${businessName ?? "a business in your sandbox"}, so the message was stored there. No other field chooses the business.`;
    case "duplicate":
      return "This provider message id was already stored for this channel (unique channel and message id). Nothing else ran.";
    case "rejected_unknown_destination":
      return `No channel is registered for phone_number_id ${phone}. There is no default business, so nothing was stored for any business.`;
    case "rejected_invalid_payload":
      return "The payload is missing a required field.";
  }
}

/** Payload and routing stages for one simulated inbound message. */
export function routingStages(
  result: Pick<MessageResult, "decision" | "normalized" | "payload">,
  businessName: string | undefined,
  idPrefix = "msg",
): TraceStage[] {
  const routed = result.decision === "routed";
  return [
    {
      id: `${idPrefix}-payload`,
      title: "Inbound payload",
      status: "pass",
      description:
        "Built in WhatsApp Cloud API shape and parsed by the same code as the real webhook. The signature check does not apply here: the simulator is authenticated by your session.",
      children: <PayloadViewer value={result.payload} label="WhatsApp payload" />,
    },
    {
      id: `${idPrefix}-routing`,
      title: "Routing decision",
      status: routed ? "pass" : "blocked",
      layer: result.decision === "duplicate" ? "Constraint" : "SQL function",
      description: reason(result, businessName),
      children: (
        <dl className="grid grid-cols-[8rem_minmax(0,1fr)] gap-x-2 gap-y-1 rounded-xl border bg-card px-3 py-2 text-sm max-sm:grid-cols-1">
          <dt className="text-muted-foreground">Decision</dt>
          <dd data-testid="routing-decision">
            <Code>{result.decision}</Code>{" "}
            <span className="text-muted-foreground">{decisionLabel(result.decision)}</span>
          </dd>
          <dt className="text-muted-foreground">phone_number_id</dt>
          <dd>
            <Code>{result.normalized.phone_number_id}</Code>
          </dd>
          <dt className="text-muted-foreground">Message id</dt>
          <dd>
            <Code>{result.normalized.wamid}</Code>
          </dd>
        </dl>
      ),
    },
  ];
}
