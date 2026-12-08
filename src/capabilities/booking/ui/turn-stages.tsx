// Renders one booking turn (TurnTrace from the shared Edge Function code) as trace
// stages. Used by the WhatsApp simulator and the AI Safety Lab.
import { ShieldBanIcon } from "lucide-react";

import type { TurnTrace } from "@/capabilities/messaging/demo-inbound";
import { ChatPreview, type ChatMessage } from "@/components/product/chat-preview";
import { CheckList, type CheckItem } from "@/components/product/check-list";
import { SourceBadge, type Source } from "@/components/product/source-badge";
import type { TraceStage } from "@/components/product/trace-timeline";

import {
  blockedLabel,
  checkLabel,
  eventLabel,
  outcomeLabel,
  prepareLabel,
} from "./labels";

type Attempt = TurnTrace["attempts"][number];

const SOURCE: Record<Attempt["mode"], Source> = {
  simulated: "simulated-model",
  injected: "injected-output",
  live: "live-model",
};

export interface TurnStageOptions {
  /** What the customer sent, for the reply preview. */
  customerText?: string;
  onButtonPress?: (button: { id: string; title: string }) => void;
  buttonsDisabled?: boolean;
  /** Prefix for stage ids so several timelines can share a page. */
  idPrefix?: string;
}

export function validationItems(attempt: Attempt): CheckItem[] {
  return (attempt.apply.validation ?? []).map((check) => ({
    name: checkLabel(check.check),
    result: check.result,
    layer: check.layer,
    code: check.code ?? undefined,
    detail: check.detail,
  }));
}

export function isBlocked(trace: TurnTrace | undefined): boolean {
  return Boolean(
    trace?.attempts.some(
      (a) => a.apply.blocked || a.apply.validation?.some((c) => c.result === "blocked"),
    ),
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[9rem_minmax(0,1fr)] gap-2 py-1 text-sm max-sm:grid-cols-1 max-sm:gap-0">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

function Code({ children }: { children: React.ReactNode }) {
  return <code className="rounded-sm bg-muted px-1 font-mono text-xs">{children}</code>;
}

function AttemptHeading({ attempt, total }: { attempt: Attempt; total: number }) {
  if (total < 2) return null;
  return (
    <p className="text-xs font-medium text-muted-foreground">
      Attempt {attempt.attempt} of {total}
    </p>
  );
}

export function SafeRefusal({
  blocked,
  reply,
  handedOff,
}: {
  blocked: string;
  reply?: string;
  handedOff?: boolean;
}) {
  return (
    <div
      role="note"
      className="flex gap-3 rounded-xl border border-[color-mix(in_oklch,var(--mo-blocked)_45%,var(--border))] bg-[color-mix(in_oklch,var(--mo-blocked)_8%,var(--card))] px-3 py-2.5"
    >
      <ShieldBanIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-blocked" />
      <div className="min-w-0 text-sm">
        <p className="font-medium">Safe refusal</p>
        <p className="text-muted-foreground">
          Blocked because {blockedLabel(blocked)}.{" "}
          {handedOff
            ? "The conversation was handed to staff instead."
            : reply
              ? "The customer receives the server reply below instead."
              : "Nothing was sent to the customer."}
        </p>
      </div>
    </div>
  );
}

function replyMessages(trace: TurnTrace, customerText?: string): ChatMessage[] {
  const messages: ChatMessage[] = [];
  if (customerText) messages.push({ id: "in", direction: "inbound", text: customerText });
  if (trace.outbound) {
    messages.push({
      id: trace.outbound.id,
      direction: "outbound",
      text: trace.outbound.body,
      status: trace.outbound.status,
      buttons: trace.outbound.buttons,
    });
  }
  return messages;
}

/** Stages for one booking turn, in order: state, candidates, model, validation, outcome, dispatch. */
export function bookingStages(trace: TurnTrace, options: TurnStageOptions = {}): TraceStage[] {
  const p = options.idPrefix ?? "turn";
  const stages: TraceStage[] = [];
  const attempts = trace.attempts;
  const last = attempts.at(-1);

  if (!last) {
    const status = trace.prepare.status;
    const decided = status === "decided";
    stages.push({
      id: `${p}-prepare`,
      title: decided ? "Booking decision" : "Booking turn",
      status: status === "already_processed" ? "blocked" : "pass",
      layer: status === "already_processed" ? "SQL function" : undefined,
      description: decided
        ? outcomeLabel(String((trace.prepare as { outcome?: unknown }).outcome ?? "decided"))
        : prepareLabel(status),
    });
  } else {
    const ctx = attempts[0].context;
    stages.push({
      id: `${p}-state`,
      title: "Authoritative state",
      status: "pass",
      description: "Read from the database with the booking request row locked.",
      children: (
        <dl className="rounded-xl border bg-card px-3 py-1.5">
          <Field label="Customer event">
            {eventLabel(ctx.customer_event.type)}
            {ctx.customer_event.slot_code ? (
              <>
                {" "}
                <Code>{ctx.customer_event.slot_code}</Code>
              </>
            ) : null}
          </Field>
          <Field label="State version">
            <span className="tabular">{ctx.state_version}</span>
          </Field>
          <Field label="Current offer">
            {ctx.current_offer ? (
              <>
                <Code>{ctx.current_offer.code}</Code> {ctx.current_offer.label}
              </>
            ) : (
              "None"
            )}
          </Field>
          <Field label="Rejected here">
            {ctx.rejected.length ? (
              <span className="flex flex-wrap gap-1.5">
                {ctx.rejected.map((r) => (
                  <Code key={r.code}>{r.code}</Code>
                ))}
              </span>
            ) : (
              "None"
            )}
          </Field>
        </dl>
      ),
    });

    stages.push({
      id: `${p}-candidates`,
      title: "Candidates sent to the model",
      status: "pass",
      layer: "SQL function",
      description: `${ctx.candidates.length} eligible slot${ctx.candidates.length === 1 ? "" : "s"} from app.eligible_slots. Only these codes reach the model.`,
      children: (
        <ul className="flex flex-wrap gap-1.5 text-xs">
          {ctx.candidates.map((c) => (
            <li key={c.code} className="rounded-md border bg-card px-1.5 py-0.5">
              <span className="font-mono">{c.code}</span>{" "}
              <span className="text-muted-foreground">{c.label}</span>
            </li>
          ))}
          {ctx.rejected.map((r) => (
            <li
              key={`rejected-${r.code}`}
              className="rounded-md border border-dashed px-1.5 py-0.5 text-muted-foreground"
            >
              <s className="font-mono">{r.code}</s> filtered before model
            </li>
          ))}
          {ctx.candidates.length === 0 && ctx.rejected.length === 0 ? (
            <li className="text-muted-foreground">No eligible slots.</li>
          ) : null}
        </ul>
      ),
    });

    stages.push({
      id: `${p}-model`,
      title: "Model output",
      status: "pass",
      description: "Only an intent and a slot code are used. The model never writes the reply.",
      children: (
        <div className="flex flex-col gap-3">
          {attempts.map((attempt) => (
            <div key={attempt.attempt} className="flex flex-col gap-1.5">
              <AttemptHeading attempt={attempt} total={attempts.length} />
              <SourceBadge source={SOURCE[attempt.mode]} detail={attempt.model ?? undefined} />
              <pre className="overflow-x-auto rounded-xl border bg-muted/50 px-3 py-2 font-mono text-xs">
                {JSON.stringify(attempt.raw_output, null, 2)}
              </pre>
            </div>
          ))}
        </div>
      ),
    });

    stages.push({
      id: `${p}-validation`,
      title: "Validation",
      status: attempts.some((a) => a.apply.validation?.some((c) => c.result === "blocked"))
        ? "blocked"
        : "pass",
      layer: "SQL function",
      description: "public.booking_apply_decision checks the output in order.",
      children: (
        <div className="flex flex-col gap-3">
          {attempts.map((attempt) => (
            <div key={attempt.attempt} className="flex flex-col gap-1.5">
              <AttemptHeading attempt={attempt} total={attempts.length} />
              <CheckList items={validationItems(attempt)} />
            </div>
          ))}
        </div>
      ),
    });
  }

  const handedOff = last?.apply.outcome === "handed_off";
  if (last || trace.outbound) {
    stages.push({
      id: `${p}-outcome`,
      title: "Outcome",
      status: last?.apply.blocked ? "blocked" : "pass",
      description: last ? outcomeLabel(last.apply.outcome) : undefined,
      children: (
        <div className="flex flex-col gap-2">
          {last?.apply.blocked ? (
            <SafeRefusal
              blocked={last.apply.blocked}
              reply={trace.outbound?.body}
              handedOff={handedOff}
            />
          ) : null}
          {trace.outbound ? (
            <ChatPreview
              label="Reply preview"
              messages={replyMessages(trace, options.customerText)}
              onButtonPress={options.onButtonPress}
              buttonsDisabled={options.buttonsDisabled}
            />
          ) : (
            <p className="text-sm text-muted-foreground">No outbound message.</p>
          )}
          {trace.outbound ? (
            <p className="text-xs text-muted-foreground">
              Rendered on the server from template <Code>{trace.outbound.template_key}</Code>.
            </p>
          ) : null}
        </div>
      ),
    });
  }

  if (trace.dispatch) {
    const claim = trace.dispatch.claim;
    stages.push({
      id: `${p}-dispatch`,
      title: "Dispatch",
      status: claim.status === "submitting" ? "pass" : "blocked",
      layer: "SQL function",
      description:
        claim.status === "submitting"
          ? "public.claim_outbound re-checked the offer and claimed the message for sending."
          : `public.claim_outbound refused to send: ${claim.reason ?? claim.status}.`,
      children: (
        <dl className="rounded-xl border bg-card px-3 py-1.5">
          <Field label="Claim status">
            <Code>{claim.status}</Code>
          </Field>
          {trace.dispatch.provider_message_id ? (
            <Field label="Provider id">
              <Code>{trace.dispatch.provider_message_id}</Code>
            </Field>
          ) : null}
          <Field label="Provider">Simulated provider: no real WhatsApp number</Field>
        </dl>
      ),
    });
  }
  return stages;
}
