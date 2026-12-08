import { Suspense } from "react";
import type { Metadata } from "next";

import { buildCommit, loadEvidence } from "@/capabilities/lab/server/evidence";
import { EvidenceView } from "@/capabilities/lab/ui/evidence-view";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Evidence" };

export default function EvidencePage() {
  return (
    <div className="flex flex-col gap-4">
      <p className="max-w-3xl text-sm text-muted-foreground">
        The last recorded run of the test suites: database tests, unit, integration, end to end and the
        mutation check. These are recorded results with their commit and date, not results run in your
        session. Live checks are in the other labs.
      </p>
      <Suspense fallback={<Skeleton className="h-64 rounded-xl" />}>
        <Evidence />
      </Suspense>
    </div>
  );
}

async function Evidence() {
  const load = await loadEvidence();
  return <EvidenceView load={load} buildCommit={buildCommit()} />;
}
