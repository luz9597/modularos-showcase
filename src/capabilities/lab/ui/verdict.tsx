import { CircleHelpIcon, ShieldBanIcon, TriangleAlertIcon, type LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

import type { Verdict } from "../probe-client";

export const VERDICT: Record<Verdict, { label: string; icon: LucideIcon; tone: string }> = {
  blocked: { label: "Blocked", icon: ShieldBanIcon, tone: "text-blocked" },
  leak: { label: "Leak", icon: TriangleAlertIcon, tone: "text-danger" },
  inconclusive: { label: "Inconclusive", icon: CircleHelpIcon, tone: "text-warning" },
};

/** Verdict in words; the icon carries the hue so the words keep full contrast. */
export function VerdictBadge({ verdict, className }: { verdict: Verdict; className?: string }) {
  const { label, icon: Icon, tone } = VERDICT[verdict];
  return (
    <span
      data-verdict={verdict}
      className={cn(
        "inline-flex items-center gap-1.5 text-xs font-semibold whitespace-nowrap",
        verdict === "leak" && "rounded-md border border-danger px-1.5 py-0.5 uppercase",
        className,
      )}
    >
      <Icon aria-hidden className={cn("size-4 shrink-0", tone)} />
      {label}
    </span>
  );
}
