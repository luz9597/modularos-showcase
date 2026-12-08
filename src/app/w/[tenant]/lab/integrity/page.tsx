import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { WaypointsIcon } from "lucide-react";

import { toLabData } from "@/capabilities/recruitment/lab-data";
import { NoRecruitment } from "@/capabilities/recruitment/ui/gate";
import { IntegrityLab } from "@/capabilities/recruitment/ui/integrity-lab";
import {
  listCandidates,
  listInterviews,
  listQuestions,
  listTemplates,
  readTimestamp,
} from "@/capabilities/recruitment/server/queries";
import { resolveRecruitmentWorkspace } from "@/capabilities/recruitment/server/workspace";
import { EmptyState } from "@/components/product/empty-state";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Historical Integrity Lab" };

export default function IntegrityLabPage({ params }: { params: Promise<{ tenant: string }> }) {
  return (
    <div className="flex flex-col gap-4">
      <p className="max-w-3xl text-sm text-muted-foreground">
        Publish a new version of an interview question, start a new interview, and check that the
        earlier interview still shows the exact words it was asked. Every action runs against your
        sandbox; checks show a result only after they run. Candidates and answers are synthetic.
      </p>
      <Suspense fallback={<Skeleton className="h-[32rem] rounded-xl" />}>
        <Lab params={params} />
      </Suspense>
    </div>
  );
}

async function Lab({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  const resolved = await resolveRecruitmentWorkspace(tenant);
  if (resolved.kind === "missing") notFound();
  if (resolved.kind === "disabled") {
    return <NoRecruitment workspace={resolved.workspace} suggestion={resolved.suggestion} path="/lab/integrity" />;
  }
  const { workspace } = resolved;
  const [questions, templates, candidates, interviews] = await Promise.all([
    listQuestions(workspace.id),
    listTemplates(workspace.id),
    listCandidates(workspace.id),
    listInterviews(workspace.id),
  ]);
  const readAt = await readTimestamp();
  const data = toLabData({ tenant: workspace.slug, readAt, questions, templates, candidates, interviews });
  if (data.questions.length === 0) {
    return (
      <EmptyState
        icon={WaypointsIcon}
        title="No interview questions yet"
        description="This lab needs a question that belongs to an interview template."
      />
    );
  }
  return <IntegrityLab data={data} />;
}
