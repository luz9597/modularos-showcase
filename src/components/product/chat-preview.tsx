import { cn } from "@/lib/utils";

import { tenantBrandStyle } from "@/components/shell/brand";

export interface ChatMessage {
  id: string;
  direction: "inbound" | "outbound";
  text: string;
  /** Preformatted time label, for example "14:02". */
  time?: string;
  /** Short delivery note for outbound messages, for example "queued" or "submitted". */
  status?: string;
}

/**
 * WhatsApp-style preview. Outbound bubbles use the tenant brand colour as a tint
 * with foreground text, so contrast holds for any brand colour.
 */
export function ChatPreview({
  messages,
  brandColor,
  label = "Conversation",
  className,
}: {
  messages: ChatMessage[];
  /** Overrides the brand colour inherited from the workspace shell. */
  brandColor?: string;
  label?: string;
  className?: string;
}) {
  return (
    <ol
      aria-label={label}
      style={brandColor ? tenantBrandStyle(brandColor) : undefined}
      className={cn(
        "flex flex-col gap-2 rounded-xl border bg-muted/40 p-3",
        className,
      )}
    >
      {messages.map((message) => {
        const outbound = message.direction === "outbound";
        return (
          <li
            key={message.id}
            className={cn("flex", outbound ? "justify-end" : "justify-start")}
          >
            <div
              className={cn(
                "max-w-[85%] rounded-xl border px-3 py-1.5 text-sm break-words whitespace-pre-wrap",
                outbound
                  ? "rounded-br-sm border-[color-mix(in_oklch,var(--tenant)_35%,var(--border))] bg-[color-mix(in_oklch,var(--tenant)_14%,var(--card))]"
                  : "rounded-bl-sm bg-card",
              )}
            >
              <span className="sr-only">
                {outbound ? "Business: " : "Customer: "}
              </span>
              {message.text}
              {message.time || message.status ? (
                <span className="mt-0.5 block text-right text-[0.6875rem] text-muted-foreground tabular">
                  {[message.status, message.time].filter(Boolean).join(" · ")}
                </span>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
