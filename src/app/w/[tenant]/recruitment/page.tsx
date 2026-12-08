import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { ClipboardListIcon } from "lucide-react";

import { RecruitmentTabs, SyntheticNote } from "@/capabilities/recruitment/ui/common";
import { NewQuestionForm } from "@/capabilities/recruitment/ui/forms";
import { NoRecruitment } from "@/capabilities/recruitment/ui/gate";
import { QuestionCard } from "@/capabilities/recruitment/ui/question-card";
import { listInterviews, listQuestions } from "@/capabilities/recruitment/server/queries";
import { resolveRecruitmentWorkspace } from "@/capabilities/recruitment/server/workspace";
import { EmptyState } from "@/components/product/empty-state";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Question library" };

export default function QuestionLibraryPage({ params }: { params: Promise<{ tenant: string }> }) {
  return (
    <div className="flex max-w-7xl flex-col gap-5">
      <Suspense fallback={<LibrarySkeleton />}>
        <Library params={params} />
      </Suspense>
    </div>
  );
}

async function Library({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  const resolved = await resolveRecruitmentWorkspace(tenant);
  if (resolved.kind === "missing") notFound();
  if (resolved.kind === "disabled") {
    return <NoRecruitment workspace={resolved.workspace} suggestion={resolved.suggestion} path="/recruitment" />;
  }
  const { workspace } = resolved;
  const [questions, interviews] = await Promise.all([
    listQuestions(workspace.id),
    listInterviews(workspace.id),
  ]);
  const boundCounts = new Map<string, number>();
  for (const interview of interviews) {
    for (const q of interview.interview_questions) {
      boundCounts.set(q.question_version_id, (boundCounts.get(q.question_version_id) ?? 0) + 1);
    }
  }

  return (
    <>
      <RecruitmentTabs slug={workspace.slug} active="questions" />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_22rem]">
        <section aria-labelledby="library-heading" className="flex min-w-0 flex-col gap-3">
          <div className="flex flex-col gap-1">
            <h2 id="library-heading" className="text-sm font-semibold">
              Questions
            </h2>
            <p className="max-w-3xl text-sm text-muted-foreground">
              A question has no text of its own. Its text lives in numbered versions that the
              database never changes; publishing adds the next version, and interviews keep the
              version they started with.
            </p>
            <SyntheticNote />
          </div>
          {questions.length === 0 ? (
            <EmptyState
              icon={ClipboardListIcon}
              title="No questions yet"
              description="Create the first question with the form on this page."
            />
          ) : (
            <div className="flex flex-col gap-3">
              {questions.map((question) => (
                <QuestionCard
                  key={question.id}
                  tenant={workspace.slug}
                  question={question}
                  boundCounts={boundCounts}
                />
              ))}
            </div>
          )}
        </section>
        <section aria-labelledby="new-question-heading" className="flex min-w-0 flex-col gap-3">
          <h2 id="new-question-heading" className="text-sm font-semibold">
            New question
          </h2>
          <NewQuestionForm tenant={workspace.slug} />
          <p className="text-xs text-muted-foreground">
            Created through <code className="font-mono">public.create_question</code> at version 1. New
            questions join the library; templates in this demo are fixed, so they are not asked in
            interviews until a template includes them.
          </p>
        </section>
      </div>
    </>
  );
}

function LibrarySkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-busy="true">
      <Skeleton className="h-9 w-64" />
      {Array.from({ length: 3 }, (_, i) => (
        <Skeleton key={i} className="h-36 rounded-xl" />
      ))}
    </div>
  );
}
