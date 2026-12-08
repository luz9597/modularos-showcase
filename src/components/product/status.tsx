import {
  CircleCheckIcon,
  CircleDashedIcon,
  CircleXIcon,
  LoaderCircleIcon,
  ShieldBanIcon,
  type LucideIcon,
} from "lucide-react";

import { cn } from "@/lib/utils";

export type Status = "pass" | "blocked" | "error" | "pending" | "running";

/**
 * "Blocked" is the system working (a guard refused something) so it has its own
 * hue and a shield, never the error red. Words stay in the foreground colour for
 * contrast; the hue is carried by the icon.
 */
export const STATUS: Record<
  Status,
  { label: string; icon: LucideIcon; tone: string }
> = {
  pass: { label: "Pass", icon: CircleCheckIcon, tone: "text-success" },
  blocked: { label: "Blocked", icon: ShieldBanIcon, tone: "text-blocked" },
  error: { label: "Error", icon: CircleXIcon, tone: "text-danger" },
  pending: {
    label: "Not run",
    icon: CircleDashedIcon,
    tone: "text-muted-foreground",
  },
  running: { label: "Running", icon: LoaderCircleIcon, tone: "text-primary" },
};

export function StatusIcon({
  status,
  className,
}: {
  status: Status;
  className?: string;
}) {
  const { icon: Icon, tone } = STATUS[status];
  return (
    <Icon
      aria-hidden
      className={cn(
        "size-4 shrink-0",
        tone,
        status === "running" && "motion-safe:animate-spin",
        className,
      )}
    />
  );
}
