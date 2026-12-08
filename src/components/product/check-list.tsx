import { cn } from "@/lib/utils";

import { STATUS, StatusIcon } from "./status";

export type CheckResult = "pass" | "blocked" | "error" | "pending";
export type EnforcingLayer =
  "App" | "SQL function" | "Trigger" | "RLS" | "Constraint";

export interface CheckItem {
  name: string;
  result: CheckResult;
  /** One of the known layers; other strings from the database are shown as given. */
  layer: EnforcingLayer | (string & {});
  /** Error code when refused, for example "MO012" or "23514". */
  code?: string;
  /** Short extra context from the enforcing layer. */
  detail?: string;
}

/** Named checks in the order they ran, each with its result, enforcing layer and error code. */
export function CheckList({
  items,
  className,
}: {
  items: CheckItem[];
  className?: string;
}) {
  return (
    <ol className={cn("divide-y rounded-xl border bg-card", className)}>
      {items.map((item, index) => (
        <li
          key={`${index}-${item.name}`}
          data-result={item.result}
          className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-x-3 px-3 py-2 sm:items-center"
        >
          <StatusIcon status={item.result} className="mt-0.5 sm:mt-0" />
          <div className="flex min-w-0 flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
            <span className="flex flex-col sm:flex-1">
              <span className="text-sm">{item.name}</span>
              {item.detail ? (
                <span className="text-xs break-words text-muted-foreground">
                  {item.detail}
                </span>
              ) : null}
            </span>
            <span className="flex items-center gap-2">
              <LayerBadge layer={item.layer} />
              {item.code ? (
                <code className="rounded-sm bg-muted px-1 text-xs">
                  {item.code}
                </code>
              ) : null}
            </span>
          </div>
          <span
            className={cn(
              "text-right text-xs leading-5 font-medium sm:w-14",
              item.result === "pending" && "font-normal text-muted-foreground",
            )}
          >
            {STATUS[item.result].label}
          </span>
        </li>
      ))}
    </ol>
  );
}

export function LayerBadge({ layer }: { layer: EnforcingLayer | (string & {}) }) {
  return (
    <span className="inline-flex h-5 items-center rounded-md border px-1.5 text-[0.6875rem] whitespace-nowrap text-muted-foreground">
      <span className="sr-only">Enforced by </span>
      {layer}
    </span>
  );
}
