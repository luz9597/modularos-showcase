"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { BellRingIcon } from "lucide-react";

import { SourceBadge } from "@/components/product/source-badge";
import { Button } from "@/components/ui/button";

import { runGalleryReminders } from "../server/actions";

interface Run {
  ranAt: string;
  newReminders: number;
}

const clock = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  timeZone: "UTC",
});

/** Runs the reminder job for this workspace and lists what each run reported, this session only. */
export function RemindersPanel({ tenantId, windowHours }: { tenantId: string; windowHours: number }) {
  const router = useRouter();
  const [runs, setRuns] = useState<Run[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function run() {
    setError(null);
    startTransition(async () => {
      const result = await runGalleryReminders(tenantId);
      if ("error" in result) {
        setError(result.error);
        return;
      }
      setRuns((previous) => [result, ...previous].slice(0, 5));
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col gap-3 rounded-xl border bg-card p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <p className="max-w-2xl text-sm text-muted-foreground">
          Eligible: open galleries with no download that expire within {windowHours} hours. Each
          gallery gets at most one expiry reminder, however often the job runs. The job records
          the reminder; this demo does not send a message.
        </p>
        <Button onClick={run} disabled={pending} className="h-11 shrink-0 self-start md:h-8">
          <BellRingIcon aria-hidden />
          {pending ? "Running" : "Run reminders now"}
        </Button>
      </div>
      <div aria-live="polite" className="flex flex-col gap-1.5">
        {error ? (
          <p role="alert" className="text-sm text-danger">
            {error}
          </p>
        ) : null}
        {runs.length > 0 ? (
          <ol className="flex flex-col gap-1.5" data-testid="reminder-runs">
            {runs.map((r) => (
              <li key={r.ranAt} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                <SourceBadge source="run-now" detail={`${clock.format(new Date(r.ranAt))} UTC`} />
                <span>
                  <span className="font-medium tabular">{r.newReminders}</span>{" "}
                  {r.newReminders === 1 ? "new reminder" : "new reminders"}
                  {r.newReminders === 0 ? (
                    <span className="text-muted-foreground">
                      . Nothing newly eligible; galleries already reminded are skipped.
                    </span>
                  ) : null}
                </span>
              </li>
            ))}
          </ol>
        ) : null}
      </div>
    </div>
  );
}
