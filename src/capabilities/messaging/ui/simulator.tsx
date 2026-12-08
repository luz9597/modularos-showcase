"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { RefreshCwIcon, RepeatIcon, SendIcon } from "lucide-react";

import { bookingStages } from "@/capabilities/booking/ui/turn-stages";
import {
  DemoInboundError,
  sendSimulatedMessage,
  UNKNOWN_PHONE_NUMBER_ID,
  type MessageRequest,
  type MessageResult,
} from "@/capabilities/messaging/demo-inbound";
import { routingStages } from "@/capabilities/messaging/ui/routing-stages";
import { TraceTimeline } from "@/components/product/trace-timeline";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/browser";
import { cn } from "@/lib/utils";

export interface SimulatorDestination {
  phoneNumberId: string;
  displayPhone: string;
  name: string;
  slug: string;
}

function randomCustomer() {
  const digits = Array.from(crypto.getRandomValues(new Uint8Array(7)), (n) => n % 10).join("");
  return `55119${digits}`;
}

const fieldClass =
  "h-11 w-full min-w-0 rounded-lg border border-input bg-card px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/40 md:h-9";

interface Exchange {
  request: MessageRequest;
  result: MessageResult;
}

export function Simulator({
  destinations,
  currentSlug,
  initialCustomer,
  liveModel,
}: {
  destinations: SimulatorDestination[];
  currentSlug: string;
  initialCustomer: string;
  /** The configured live model's name, or null when this deployment has none. */
  liveModel: string | null;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const current = destinations.find((d) => d.slug === currentSlug);
  const [destination, setDestination] = useState(current?.phoneNumberId ?? UNKNOWN_PHONE_NUMBER_ID);
  const [customer, setCustomer] = useState(initialCustomer);
  const [text, setText] = useState("Hi, I would like to book a time");
  const [model, setModel] = useState<"simulated" | "live">("simulated");
  const [last, setLast] = useState<Exchange | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function send(request: MessageRequest) {
    setError(null);
    startTransition(async () => {
      try {
        const result = await sendSimulatedMessage(createClient(), request);
        setLast({ request, result });
        // Show the new state of the inbox. A message routed to this workspace opens its thread.
        const target = destinations.find((d) => d.phoneNumberId === request.phone_number_id);
        if (result.decision === "routed" && result.conversation_id && target?.slug === currentSlug) {
          router.replace(`${pathname}?c=${result.conversation_id}`, { scroll: false });
        } else {
          router.refresh();
        }
      } catch (e) {
        setError(e instanceof DemoInboundError ? e.message : "The request failed. Try again.");
      }
    });
  }

  function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    send({
      kind: "message",
      phone_number_id: destination,
      from: customer,
      text,
      wamid: `wamid.ui.${crypto.randomUUID()}`,
      profile_name: "Simulator customer",
      model,
    });
  }

  const routedTo = last
    ? destinations.find((d) => d.phoneNumberId === last.request.phone_number_id)
    : undefined;
  const customerText = last?.request.text ?? last?.request.reply?.title;

  return (
    <div className="flex flex-col gap-4">
      <form onSubmit={onSubmit} className="flex flex-col gap-3 rounded-xl border bg-card p-4">
        <div className="flex flex-col gap-1">
          <label htmlFor="sim-destination" className="text-label font-medium">
            Destination number
          </label>
          <select
            id="sim-destination"
            value={destination}
            onChange={(e) => setDestination(e.target.value)}
            className={fieldClass}
          >
            {destinations.map((d) => (
              <option key={d.phoneNumberId} value={d.phoneNumberId}>
                {d.name} · {d.displayPhone}
              </option>
            ))}
            <option value={UNKNOWN_PHONE_NUMBER_ID}>
              Unknown number (not registered) · {UNKNOWN_PHONE_NUMBER_ID}
            </option>
          </select>
          <p className="text-xs text-muted-foreground">
            Only the phone_number_id <code className="font-mono">{destination}</code> is sent.
          </p>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="sim-customer" className="text-label font-medium">
            Customer number
          </label>
          <div className="flex gap-2">
            <input
              id="sim-customer"
              value={customer}
              onChange={(e) => setCustomer(e.target.value.replace(/\D/g, ""))}
              inputMode="numeric"
              pattern="[0-9]{6,20}"
              required
              className={cn(fieldClass, "font-mono")}
            />
            <Button
              type="button"
              variant="outline"
              size="icon"
              className="size-11 shrink-0 md:size-9"
              aria-label="New random customer number"
              onClick={() => setCustomer(randomCustomer())}
            >
              <RefreshCwIcon aria-hidden />
            </Button>
          </div>
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="sim-text" className="text-label font-medium">
            Message
          </label>
          <textarea
            id="sim-text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={1000}
            required
            rows={2}
            className={cn(fieldClass, "h-auto py-2 md:h-auto")}
          />
        </div>
        <div className="flex flex-col gap-1">
          <label htmlFor="sim-model" className="text-label font-medium">
            Booking model
          </label>
          <select
            id="sim-model"
            value={model}
            onChange={(e) => setModel(e.target.value === "live" ? "live" : "simulated")}
            className={fieldClass}
          >
            <option value="simulated">Simulated model (deterministic, no cost)</option>
            <option value="live" disabled={!liveModel}>
              {liveModel ? `Live model: ${liveModel}` : "Live model: not configured on this deployment"}
            </option>
          </select>
          <p className="text-xs text-muted-foreground">
            Either way the database validates the output and the reply text comes from server templates.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="submit" disabled={pending} className="h-11 md:h-9">
            <SendIcon aria-hidden />
            {pending ? "Sending" : "Send"}
          </Button>
          {last ? (
            <Button
              type="button"
              variant="outline"
              disabled={pending}
              className="h-11 md:h-9"
              onClick={() => send(last.request)}
            >
              <RepeatIcon aria-hidden />
              Resend same message id
            </Button>
          ) : null}
        </div>
        <p role="status" aria-live="polite" className="text-sm text-danger empty:hidden">
          {error ?? ""}
        </p>
        <p className="text-xs text-muted-foreground">
          Synthetic messages. Simulated provider: no real WhatsApp number.
        </p>
      </form>

      {last ? (
        <section aria-label="Result of the last send" className="flex flex-col gap-3">
          {last.result.decision === "routed" && routedTo && routedTo.slug !== currentSlug ? (
            <p className="text-sm text-muted-foreground">
              Routed to {routedTo.name}.{" "}
              <Link href={`/w/${routedTo.slug}/messages`} className="text-primary underline-offset-4 hover:underline">
                Open its messages
              </Link>
            </p>
          ) : null}
          {last.result.model_note ? (
            <p role="note" className="rounded-lg border border-warning/40 bg-warning/5 p-3 text-sm">
              {last.result.model_note === "live_budget_exhausted"
                ? "The live model budget for this sandbox is used up for today, so the simulated model answered. The trace below says so."
                : "No live model is configured on this deployment, so the simulated model answered. The trace below says so."}
            </p>
          ) : null}
          <TraceTimeline
            label="Simulator trace"
            stages={[
              ...routingStages(last.result, routedTo?.name),
              ...(last.result.booking
                ? bookingStages(last.result.booking, {
                    customerText,
                    buttonsDisabled: pending,
                    onButtonPress: (button) =>
                      send({
                        kind: "message",
                        phone_number_id: last.request.phone_number_id,
                        from: last.request.from,
                        reply: button,
                        wamid: `wamid.ui.${crypto.randomUUID()}`,
                        profile_name: "Simulator customer",
                        model: last.request.model,
                      }),
                  })
                : []),
            ]}
          />
        </section>
      ) : (
        <p className="text-sm text-muted-foreground">
          Send a message to see how it is routed and what the booking assistant does with it.
        </p>
      )}
    </div>
  );
}
