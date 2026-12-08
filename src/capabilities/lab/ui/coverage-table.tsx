import { SourceBadge } from "@/components/product/source-badge";
import { StatusIcon } from "@/components/product/status";
import { cn } from "@/lib/utils";

import { formatClock } from "../format";
import type { CoverageRow } from "../schema";

/** rls_coverage() as read at request time: every public table, its RLS flag and policy count. */
export function CoverageTable({ rows, readAt }: { rows: CoverageRow[]; readAt: string }) {
  const covered = rows.filter((r) => r.rls_enabled && r.policy_count > 0).length;
  const gaps = rows.length - covered;
  return (
    <div className="flex flex-col gap-3">
      <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <SourceBadge source="run-now" detail={`read at ${formatClock(readAt)} UTC`} />
        <code className="font-mono">select * from public.rls_coverage()</code> as your session, when this page
        loaded
      </p>
      <p className="text-sm" data-testid="coverage-summary">
        <span className="font-medium tabular">
          {covered} of {rows.length}
        </span>{" "}
        public tables have RLS enabled and at least one policy.
        {gaps > 0 ? (
          <span className="font-medium"> {gaps} do not, see the rows marked below.</span>
        ) : null}
      </p>
      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full text-sm">
          <caption className="sr-only">Row level security per public table</caption>
          <thead className="bg-muted/60 text-left text-xs text-muted-foreground">
            <tr>
              <th scope="col" className="px-3 py-2 font-medium">
                Table
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                RLS
              </th>
              <th scope="col" className="px-3 py-2 text-right font-medium">
                Policies
              </th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {rows.map((r) => {
              const ok = r.rls_enabled && r.policy_count > 0;
              return (
                <tr key={r.table_name} data-table={r.table_name} data-covered={ok} className={cn(!ok && "bg-danger/10")}>
                  <th scope="row" className="px-3 py-1.5 text-left font-mono text-xs font-normal break-all">
                    {r.table_name}
                  </th>
                  <td className="px-3 py-1.5">
                    <span className="inline-flex items-center gap-1.5 text-xs">
                      <StatusIcon status={r.rls_enabled ? "pass" : "error"} className="size-3.5" />
                      {r.rls_enabled ? "Enabled" : "Off"}
                    </span>
                  </td>
                  <td className="px-3 py-1.5 text-right tabular">{r.policy_count}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
