import type { ReactNode } from "react";

import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

import type { EnforcingLayer } from "./check-list";
import { LayerBadge } from "./check-list";
import { STATUS, StatusIcon, type Status } from "./status";

export interface TraceStage {
  id: string;
  title: string;
  status: Status;
  /** Layer that enforced the outcome of this stage, when one did. */
  layer?: EnforcingLayer | (string & {});
  description?: string;
  children?: ReactNode;
}

/** Ordered stages of one run. Pending stages without content show a skeleton. */
export function TraceTimeline({
  stages,
  label = "Trace",
  className,
}: {
  stages: TraceStage[];
  label?: string;
  className?: string;
}) {
  return (
    <ol aria-label={label} className={cn("flex flex-col", className)}>
      {stages.map((stage, index) => {
        const last = index === stages.length - 1;
        return (
          <li
            key={stage.id}
            data-status={stage.status}
            className="relative flex gap-3"
          >
            <div className="flex flex-col items-center">
              <span className="flex size-6 items-center justify-center rounded-full border bg-card">
                <StatusIcon status={stage.status} className="size-3.5" />
              </span>
              {last ? null : (
                <span aria-hidden className="w-px flex-1 bg-border" />
              )}
            </div>
            <div className={cn("min-w-0 flex-1", last ? "pb-0" : "pb-5")}>
              <div className="flex min-h-6 flex-wrap items-center gap-x-2 gap-y-1">
                <span className="text-xs text-muted-foreground tabular">
                  {index + 1}
                </span>
                <h3 className="text-sm font-medium">{stage.title}</h3>
                <span className="sr-only">
                  Status: {STATUS[stage.status].label}
                </span>
                {stage.layer ? <LayerBadge layer={stage.layer} /> : null}
              </div>
              {stage.description ? (
                <p className="mt-0.5 text-sm text-muted-foreground">
                  {stage.description}
                </p>
              ) : null}
              {stage.children ? (
                <div className="mt-2 min-w-0">{stage.children}</div>
              ) : stage.status === "pending" || stage.status === "running" ? (
                <div className="mt-2 flex flex-col gap-1.5" aria-hidden>
                  <Skeleton className="h-3 w-3/4" />
                  <Skeleton className="h-3 w-1/2" />
                </div>
              ) : null}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
