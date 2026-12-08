"use client";

import { useState } from "react";
import { CheckIcon, ChevronRightIcon, CopyIcon } from "lucide-react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Collapsible JSON payload with a copy button. Wide payloads scroll inside their own box. */
export function PayloadViewer({
  value,
  label = "Payload",
  defaultOpen = false,
  className,
}: {
  value: unknown;
  label?: string;
  defaultOpen?: boolean;
  className?: string;
}) {
  const json = JSON.stringify(value, null, 2) ?? String(value);
  const [copied, setCopied] = useState<"idle" | "copied" | "failed">("idle");

  async function copy() {
    try {
      await navigator.clipboard.writeText(json);
      setCopied("copied");
    } catch {
      setCopied("failed");
    }
    window.setTimeout(() => setCopied("idle"), 2000);
  }

  return (
    <details
      open={defaultOpen}
      className={cn("group rounded-xl border bg-card", className)}
    >
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 py-1.5 text-sm outline-none select-none md:min-h-9 focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <ChevronRightIcon
          aria-hidden
          className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90 motion-reduce:transition-none"
        />
        <span className="font-medium">{label}</span>
        <span className="text-xs text-muted-foreground tabular">
          {json.split("\n").length} lines
        </span>
      </summary>
      <div className="relative border-t">
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          onClick={copy}
          aria-label={`Copy ${label}`}
          className="absolute top-1 right-1 size-11 bg-card md:top-1.5 md:right-1.5 md:size-7"
        >
          {copied === "copied" ? (
            <CheckIcon aria-hidden className="text-success" />
          ) : (
            <CopyIcon aria-hidden />
          )}
        </Button>
        <span role="status" className="sr-only">
          {copied === "copied"
            ? "Copied to clipboard"
            : copied === "failed"
              ? "Copy failed"
              : ""}
        </span>
        {/* Focusable so keyboard users can scroll it (axe scrollable-region-focusable). */}
        <pre
          tabIndex={0}
          aria-label={label}
          className="max-h-96 overflow-auto bg-muted/50 p-3 pr-14 font-mono md:pr-10 text-xs leading-relaxed focus-visible:outline-2 focus-visible:outline-ring"
        >
          <code>{json}</code>
        </pre>
      </div>
    </details>
  );
}
