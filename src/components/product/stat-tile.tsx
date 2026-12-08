import { cn } from "@/lib/utils";

/** One metric with its unit and where it came from, for example "from sandbox data". */
export function StatTile({
  label,
  value,
  unit,
  source,
  className,
}: {
  label: string;
  value: number | string;
  unit?: string;
  source: string;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex flex-col gap-1 rounded-xl border bg-card px-4 py-3",
        className,
      )}
    >
      <span className="text-label text-muted-foreground">{label}</span>
      <span className="flex items-baseline gap-1">
        <span className="text-xl font-semibold tabular">{value}</span>
        {unit ? (
          <span className="text-sm text-muted-foreground">{unit}</span>
        ) : null}
      </span>
      <span className="text-xs text-muted-foreground">{source}</span>
    </div>
  );
}
