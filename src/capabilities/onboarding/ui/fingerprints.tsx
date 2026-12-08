import { StatusIcon } from "@/components/product/status";
import { cn } from "@/lib/utils";

import type { ReadComparison } from "../compare";
import type { FingerprintRow, Origin } from "../schema";

const time = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  timeZone: "UTC",
});

export function readTime(iso: string) {
  return `${time.format(new Date(iso))} UTC`;
}

const ORIGIN: Record<Origin, string> = {
  seeded: "Seeded",
  added: "Added by you",
  unknown: "Origin not recorded",
};

/** First 12 hex characters for display. Comparisons always use the full hash. */
export function Hash({ value, className }: { value: string; className?: string }) {
  return (
    <code className={cn("font-mono text-xs break-all", className)}>
      <span className="sr-only">SHA-256 starting </span>
      {value.slice(0, 12)}
      <span aria-hidden>…</span>
    </code>
  );
}

function Chips({ items }: { items: string[] }) {
  return (
    <ul className="flex flex-wrap gap-1" aria-label="Capabilities">
      {items.map((item) => (
        <li key={item} className="rounded-md border px-1.5 text-[0.6875rem] leading-5 text-muted-foreground">
          {item}
        </li>
      ))}
    </ul>
  );
}

/** Businesses with their capabilities and fingerprints, as read. */
export function FingerprintList({ rows, label }: { rows: FingerprintRow[]; label: string }) {
  return (
    <ul aria-label={label} className="divide-y rounded-xl border bg-card">
      {rows.map((row) => (
        <li
          key={row.tenantId}
          data-testid="fingerprint-row"
          data-slug={row.slug}
          data-hash={row.hash}
          className="grid gap-x-4 gap-y-1 px-3 py-2.5 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_auto] sm:items-center"
        >
          <span className="flex min-w-0 flex-col">
            <span className="truncate text-sm font-medium">{row.name}</span>
            <span className="truncate text-xs text-muted-foreground">
              <code className="font-mono">{row.slug}</code> · {ORIGIN[row.origin]}
            </span>
          </span>
          <Chips items={row.capabilities} />
          <Hash value={row.hash} />
        </li>
      ))}
    </ul>
  );
}

const RESULT = {
  unchanged: { status: "pass", label: "Unchanged" },
  changed: { status: "error", label: "Changed" },
  missing: { status: "error", label: "Not found in the new read" },
} as const;

/** Before and after hashes side by side, with the result of comparing them. */
export function ComparisonList({ comparison }: { comparison: ReadComparison }) {
  return (
    <ul aria-label="Fingerprints before and after" className="divide-y rounded-xl border bg-card">
      {comparison.existing.map((row) => {
        const result = RESULT[row.result];
        return (
          <li
            key={row.tenantId}
            data-testid="comparison-row"
            data-slug={row.slug}
            data-result={row.result}
            className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 px-3 py-2.5 sm:grid-cols-[auto_minmax(0,1fr)_auto_auto_7rem] sm:items-center"
          >
            <StatusIcon status={result.status} className="mt-0.5 sm:mt-0" />
            <span className="min-w-0 truncate text-sm font-medium">{row.name}</span>
            <span className="col-start-2 text-xs text-muted-foreground sm:col-start-auto">
              before <Hash value={row.before} className="text-foreground" />
            </span>
            <span className="col-start-2 text-xs text-muted-foreground sm:col-start-auto">
              after {row.after ? <Hash value={row.after} className="text-foreground" /> : "none"}
            </span>
            <span className="col-start-2 text-sm font-medium sm:col-start-auto sm:text-right">{result.label}</span>
          </li>
        );
      })}
      {comparison.added.map((row) => (
        <li
          key={row.tenantId}
          data-testid="comparison-row"
          data-slug={row.slug}
          data-result="new"
          className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 px-3 py-2.5 sm:grid-cols-[auto_minmax(0,1fr)_auto_auto_7rem] sm:items-center"
        >
          <StatusIcon status="pass" className="mt-0.5 sm:mt-0" />
          <span className="min-w-0 truncate text-sm font-medium">{row.name}</span>
          <span className="col-start-2 text-xs text-muted-foreground sm:col-start-auto">before none</span>
          <span className="col-start-2 text-xs text-muted-foreground sm:col-start-auto">
            after <Hash value={row.hash} className="text-foreground" />
          </span>
          <span className="col-start-2 text-sm font-medium sm:col-start-auto sm:text-right">New</span>
        </li>
      ))}
    </ul>
  );
}
