import {
  BookOpenIcon,
  BotIcon,
  CirclePlayIcon,
  FileClockIcon,
  FlaskConicalIcon,
  SyringeIcon,
  type LucideIcon,
} from "lucide-react";

import { cn } from "@/lib/utils";

export type Source =
  | "run-now"
  | "recorded-ci"
  | "recorded-local"
  | "explanation"
  | "simulated-model"
  | "live-model"
  | "injected-output";

const SOURCES: Record<
  Source,
  { label: string; icon: LucideIcon; tone: string }
> = {
  "run-now": { label: "Run now", icon: CirclePlayIcon, tone: "text-primary" },
  "recorded-ci": {
    label: "Recorded CI run",
    icon: FileClockIcon,
    tone: "text-muted-foreground",
  },
  "recorded-local": {
    label: "Recorded local run",
    icon: FileClockIcon,
    tone: "text-muted-foreground",
  },
  explanation: {
    label: "Explanation",
    icon: BookOpenIcon,
    tone: "text-muted-foreground",
  },
  "simulated-model": {
    label: "Simulated model",
    icon: FlaskConicalIcon,
    tone: "text-muted-foreground",
  },
  "live-model": { label: "Live model", icon: BotIcon, tone: "text-primary" },
  "injected-output": {
    label: "Injected output",
    icon: SyringeIcon,
    tone: "text-blocked",
  },
};

/**
 * Says where a result came from. Every result in the UI carries one.
 * `detail` adds the specifics, for example the model name or "commit 3f2a1c0, 8 Dec".
 */
export function SourceBadge({
  source,
  detail,
  className,
}: {
  source: Source;
  detail?: string;
  className?: string;
}) {
  const { label, icon: Icon, tone } = SOURCES[source];
  return (
    <span
      data-source={source}
      className={cn(
        "inline-flex max-w-full items-center gap-1.5 rounded-md border bg-card px-1.5 py-0.5 text-xs text-foreground",
        className,
      )}
    >
      <Icon aria-hidden className={cn("size-3.5 shrink-0", tone)} />
      <span className="font-medium whitespace-nowrap">{label}</span>
      {detail ? (
        <span className="truncate font-mono text-[0.6875rem] text-muted-foreground">
          {detail}
        </span>
      ) : null}
    </span>
  );
}
