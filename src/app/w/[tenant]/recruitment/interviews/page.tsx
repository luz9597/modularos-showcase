import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { UsersIcon } from "lucide-react";

import { InterviewStatusBadge, RecruitmentTabs, SyntheticNote } from "@/capabilities/recruitment/ui/common";
import { formatDateTime } from "@/capabilities/recruitment/ui/format";
import { StartInterviewForm } from "@/capabilities/recruitment/ui/forms";
import { NoRecruitment } from "@/capabilities/recruitment/ui/gate";
import { listCandidates, listInterviews, listTemplates } from "@/capabilities/recruitment/server/queries";
import { resolveRecruitmentWorkspace } from "@/capabilities/recruitment/server/workspace";
import { EmptyState } from "@/components/product/empty-state";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Interviews" };

export default function InterviewsPage({ params }: { params: Promise<{ tenant: string }> }) {
  return (
    <div className="flex max-w-7xl flex-col gap-5">
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <Interviews params={params} />
      </Suspense>
    </div>
  );
}

async function Interviews({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  const resolved = await resolveRecruitmentWorkspace(tenant);
  if (resolved.kind === "missing") notFound();
  if (resolved.kind === "disabled") {
    return (
      <NoRecruitment
        workspace={resolved.workspace}
        suggestion={resolved.suggestion}
        path="/recruitment/interviews"
      />
    );
  }
  const { workspace } = resolved;
  const [interviews, candidates, templates] = await Promise.all([
    listInterviews(workspace.id),
    listCandidates(workspace.id),
    listTemplates(workspace.id),
  ]);
  const canStart = candidates.length > 0 && templates.length > 0;

  return (
    <>
      <RecruitmentTabs slug={workspace.slug} active="interviews" />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_24rem]">
        <section aria-labelledby="interviews-heading" className="flex min-w-0 flex-col gap-3">
          <div className="flex flex-col gap-1">
            <h2 id="interviews-heading" className="text-sm font-semibold">
              Interviews
            </h2>
            <SyntheticNote />
          </div>
          {interviews.length === 0 ? (
            <EmptyState
              icon={UsersIcon}
              title="No interviews yet"
              description="Start one with the form on this page."
            />
          ) : (
            <ol className="divide-y rounded-xl border bg-card" aria-label="Interviews, newest first">
              {interviews.map((interview) => {
                const versions = interview.interview_questions
                  .map((q) =>
                    q.question_versions
                      ? `${q.question_versions.questions?.key ?? "question"} v${q.question_versions.version}`
                      : null,
                  )
                  .filter(Boolean)
                  .join(" · ");
                return (
                  <li
                    key={interview.id}
                    data-interview={interview.id}
                    className="grid gap-x-4 gap-y-1 px-3 py-2.5 sm:grid-cols-[minmax(0,1fr)_auto]"
                  >
                    <div className="flex min-w-0 flex-col gap-0.5">
                      <Link
                        href={`/w/${workspace.slug}/recruitment/interviews/${interview.id}`}
                        className="flex min-h-11 items-center self-start rounded-sm text-sm font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring md:min-h-0"
                      >
                        {interview.candidates?.name ?? "Unknown candidate"}
                      </Link>
                      <span className="text-xs text-muted-foreground">
                        {interview.interview_templates?.name ?? "Unknown template"} ·{" "}
                        {interview.interview_questions.length} bound questions
                      </span>
                      <span className="truncate font-mono text-[0.6875rem] text-muted-foreground" title={versions}>
                        {versions}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground tabular sm:flex-col sm:items-end">
                      <InterviewStatusBadge status={interview.status} className="text-foreground" />
                      <span>Started {formatDateTime(interview.started_at)}</span>
                      {interview.completed_at ? <span>Completed {formatDateTime(interview.completed_at)}</span> : null}
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </section>
        <section aria-labelledby="start-heading" className="flex min-w-0 flex-col gap-3">
          <h2 id="start-heading" className="text-sm font-semibold">
            Start an interview
          </h2>
          {canStart ? (
            <div className="rounded-xl border bg-card p-4">
              <StartInterviewForm
                tenant={workspace.slug}
                open="detail"
                candidates={candidates.map((c) => ({ id: c.id, label: `${c.name} · ${c.role_applied}` }))}
                templates={templates.map((t) => ({ id: t.id, label: `${t.name} · ${t.items.length} questions` }))}
              />
            </div>
          ) : (
            <EmptyState
              icon={UsersIcon}
              title="Nothing to interview with"
              description="This workspace needs at least one candidate and one template."
            />
          )}
        </section>
      </div>
    </>
  );
}
