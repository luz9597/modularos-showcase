import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeftIcon, LockIcon } from "lucide-react";
import { z } from "zod";

import { InterviewStatusBadge, SyntheticNote, VersionBadge } from "@/capabilities/recruitment/ui/common";
import { formatDateTime } from "@/capabilities/recruitment/ui/format";
import { AnswerForm, CompleteInterviewButton } from "@/capabilities/recruitment/ui/forms";
import { NoRecruitment } from "@/capabilities/recruitment/ui/gate";
import { getInterview, listQuestions } from "@/capabilities/recruitment/server/queries";
import { resolveRecruitmentWorkspace } from "@/capabilities/recruitment/server/workspace";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Interview" };

type Params = Promise<{ tenant: string; interview: string }>;

export default function InterviewPage({ params }: { params: Params }) {
  return (
    <div className="flex max-w-4xl flex-col gap-5">
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <Interview params={params} />
      </Suspense>
    </div>
  );
}

async function Interview({ params }: { params: Params }) {
  const { tenant, interview: rawId } = await params;
  const id = z.uuid().safeParse(rawId);
  if (!id.success) notFound();
  const resolved = await resolveRecruitmentWorkspace(tenant);
  if (resolved.kind === "missing") notFound();
  if (resolved.kind === "disabled") {
    return (
      <NoRecruitment workspace={resolved.workspace} suggestion={resolved.suggestion} path="/recruitment/interviews" />
    );
  }
  const { workspace } = resolved;
  const [interview, questions] = await Promise.all([
    getInterview(workspace.id, id.data),
    listQuestions(workspace.id),
  ]);
  if (!interview) notFound();
  const latest = new Map(questions.map((q) => [q.id, q]));
  const locked = interview.status === "completed";
  const unanswered = interview.interview_questions.filter((q) => !q.interview_answers).length;
  const candidate = interview.candidates?.name ?? "Unknown candidate";

  return (
    <>
      <Link
        href={`/w/${workspace.slug}/recruitment/interviews`}
        className="inline-flex min-h-11 items-center gap-1.5 self-start rounded-sm text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring md:min-h-0"
      >
        <ArrowLeftIcon aria-hidden className="size-4" />
        All interviews
      </Link>
      <section aria-labelledby="interview-heading" className="flex flex-col gap-2 rounded-xl border bg-card p-4">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <h2 id="interview-heading" className="text-base font-semibold">
            {candidate}
          </h2>
          <InterviewStatusBadge status={interview.status} />
        </div>
        <p className="text-sm text-muted-foreground">
          {interview.candidates?.role_applied ?? ""} · template {interview.interview_templates?.name ?? "unknown"}
        </p>
        <p className="text-xs text-muted-foreground tabular">
          Started {formatDateTime(interview.started_at)}
          {interview.completed_at ? ` · completed ${formatDateTime(interview.completed_at)}` : ""}
        </p>
        <SyntheticNote>
          {" "}· interview <code className="font-mono">{interview.id.slice(0, 8)}</code>
        </SyntheticNote>
        {locked ? (
          <p className="mt-1 flex items-start gap-2 text-sm">
            <LockIcon aria-hidden className="mt-0.5 size-4 shrink-0 text-blocked" />
            Completed interviews are locked by the database: answers cannot change and the interview
            never reopens (MO007).
          </p>
        ) : null}
      </section>

      <section aria-labelledby="questions-heading" className="flex flex-col gap-3">
        <h2 id="questions-heading" className="text-sm font-semibold">
          Bound questions
        </h2>
        <p className="text-sm text-muted-foreground">
          Each question was bound to one exact version when the interview started. The text below is
          that version, read from the database.
        </p>
        <ol className="flex flex-col gap-3">
          {interview.interview_questions.map((q) => {
            const version = q.question_versions;
            const library = version ? latest.get(version.question_id) : undefined;
            const newer = library && version && library.current.version > version.version ? library.current : null;
            const candidateSpecific = version?.questions?.scope === "candidate";
            return (
              <li
                key={q.id}
                data-bound-question={version?.questions?.key ?? q.id}
                data-bound-version={version?.version}
                className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-xs text-muted-foreground tabular">{q.position}.</span>
                  <h3 className="font-mono text-sm font-semibold break-all">
                    {candidateSpecific ? "Candidate-specific question" : (version?.questions?.key ?? "question")}
                  </h3>
                  {version ? <VersionBadge version={version.version} /> : null}
                  {version ? (
                    <span className="text-xs text-muted-foreground tabular">
                      version published {formatDateTime(version.created_at)}
                    </span>
                  ) : null}
                </div>
                {version ? (
                  <div className="flex flex-col gap-1">
                    <p className="text-sm">{version.prompt}</p>
                    {version.guidance ? (
                      <p className="text-xs text-muted-foreground">Guidance: {version.guidance}</p>
                    ) : null}
                  </div>
                ) : (
                  <p className="text-sm text-muted-foreground">The bound version is not visible to your session.</p>
                )}
                {newer && library ? (
                  <p className="text-xs text-muted-foreground">
                    The library is at version {newer.version} now; this interview keeps version {version?.version}.{" "}
                    <Link
                      href={`/w/${workspace.slug}/recruitment/questions/${library.id}/compare?a=${version?.version}&b=${newer.version}`}
                      className="inline-flex min-h-11 items-center rounded-sm font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring md:min-h-0"
                    >
                      Compare v{version?.version} and v{newer.version}
                    </Link>
                  </p>
                ) : null}
                {locked ? (
                  <div className="flex flex-col gap-0.5 rounded-lg bg-muted/60 px-3 py-2">
                    <p className="text-xs font-medium text-muted-foreground">
                      Answer
                      {q.interview_answers ? ` · recorded ${formatDateTime(q.interview_answers.recorded_at)}` : ""}
                    </p>
                    <p className="text-sm whitespace-pre-wrap">{q.interview_answers?.answer ?? "No answer recorded."}</p>
                  </div>
                ) : (
                  <AnswerForm
                    tenant={workspace.slug}
                    interviewQuestionId={q.id}
                    answer={q.interview_answers?.answer ?? null}
                    label={`Answer to question ${q.position}`}
                  />
                )}
              </li>
            );
          })}
        </ol>
      </section>

      {locked ? null : (
        <section aria-labelledby="complete-heading" className="flex flex-col gap-2">
          <h2 id="complete-heading" className="text-sm font-semibold">
            Finish
          </h2>
          <CompleteInterviewButton tenant={workspace.slug} interviewId={interview.id} unanswered={unanswered} />
        </section>
      )}
    </>
  );
}
