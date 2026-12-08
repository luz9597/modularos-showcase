import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeftIcon, GitCompareArrowsIcon } from "lucide-react";
import { z } from "zod";

import { changedWordCount, diffWords } from "@/capabilities/recruitment/diff";
import { InterviewStatusBadge, SyntheticNote, VersionBadge } from "@/capabilities/recruitment/ui/common";
import { formatDateTime } from "@/capabilities/recruitment/ui/format";
import { inputClass } from "@/capabilities/recruitment/ui/form-styles";
import { NoRecruitment } from "@/capabilities/recruitment/ui/gate";
import { DiffLegend, VersionDiff } from "@/capabilities/recruitment/ui/version-diff";
import { getQuestion, listInterviews, type LibraryQuestion } from "@/capabilities/recruitment/server/queries";
import { resolveRecruitmentWorkspace } from "@/capabilities/recruitment/server/workspace";
import type { InterviewRow } from "@/capabilities/recruitment/schema";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Compare versions" };

type Params = Promise<{ tenant: string; question: string }>;
type Search = Promise<Record<string, string | string[] | undefined>>;

export default function ComparePage({ params, searchParams }: { params: Params; searchParams: Search }) {
  return (
    <div className="flex max-w-7xl flex-col gap-5">
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <Compare params={params} searchParams={searchParams} />
      </Suspense>
    </div>
  );
}

function pickVersion(raw: string | string[] | undefined, question: LibraryQuestion, fallback: number) {
  const n = z.coerce.number().int().positive().safeParse(typeof raw === "string" ? raw : undefined);
  const wanted = n.success ? n.data : fallback;
  return question.versions.find((v) => v.version === wanted) ?? question.versions.find((v) => v.version === fallback)!;
}

function BoundInterviews({
  slug,
  interviews,
  versionId,
  version,
}: {
  slug: string;
  interviews: InterviewRow[];
  versionId: string;
  version: number;
}) {
  const bound = interviews.filter((i) => i.interview_questions.some((q) => q.question_version_id === versionId));
  return (
    <div className="flex flex-col gap-1.5 border-t pt-3">
      <p className="text-xs font-medium text-muted-foreground">
        Interviews bound to v{version} ({bound.length})
      </p>
      {bound.length === 0 ? (
        <p className="text-sm text-muted-foreground">None yet.</p>
      ) : (
        <ul className="flex flex-col gap-1" data-bound-to={version}>
          {bound.map((i) => (
            <li key={i.id} className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-sm">
              <Link
                href={`/w/${slug}/recruitment/interviews/${i.id}`}
                className="inline-flex min-h-11 items-center rounded-sm font-medium text-primary underline-offset-4 outline-none hover:underline focus-visible:ring-2 focus-visible:ring-ring md:min-h-0"
              >
                {i.candidates?.name ?? "Unknown candidate"}
              </Link>
              <InterviewStatusBadge status={i.status} />
              <span className="text-xs text-muted-foreground tabular">started {formatDateTime(i.started_at)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

async function Compare({ params, searchParams }: { params: Params; searchParams: Search }) {
  const [{ tenant, question: rawId }, query] = await Promise.all([params, searchParams]);
  const id = z.uuid().safeParse(rawId);
  if (!id.success) notFound();
  const resolved = await resolveRecruitmentWorkspace(tenant);
  if (resolved.kind === "missing") notFound();
  if (resolved.kind === "disabled") {
    return <NoRecruitment workspace={resolved.workspace} suggestion={resolved.suggestion} path="/recruitment" />;
  }
  const { workspace } = resolved;
  const [question, interviews] = await Promise.all([
    getQuestion(workspace.id, id.data),
    listInterviews(workspace.id),
  ]);
  if (!question) notFound();

  const latest = question.current.version;
  const a = pickVersion(query.a, question, Math.max(1, latest - 1));
  const b = pickVersion(query.b, question, latest);
  const counts = {
    prompt: changedWordCount(diffWords(a.prompt, b.prompt)),
    guidance: changedWordCount(diffWords(a.guidance ?? "", b.guidance ?? "")),
  };
  const back = `/w/${workspace.slug}/recruitment`;

  return (
    <>
      <Link
        href={back}
        className="inline-flex min-h-11 items-center gap-1.5 self-start rounded-sm text-sm text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring md:min-h-0"
      >
        <ArrowLeftIcon aria-hidden className="size-4" />
        Question library
      </Link>
      <div className="flex flex-col gap-1">
        <h2 className="flex flex-wrap items-center gap-2 text-sm font-semibold">
          <span className="font-mono break-all">{question.key}</span>
          <span className="font-normal text-muted-foreground">
            {question.versions.length} versions, latest v{latest}
          </span>
        </h2>
        <SyntheticNote />
      </div>

      {question.versions.length < 2 ? (
        <p className="rounded-xl border border-dashed bg-card px-4 py-5 text-sm text-muted-foreground">
          This question has one version. Publish another from the library to compare.
        </p>
      ) : (
        <form method="get" className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-3">
          <div className="flex min-w-28 flex-col gap-1">
            <label htmlFor="compare-a" className="text-label font-medium">
              Older side
            </label>
            <select id="compare-a" name="a" defaultValue={a.version} className={inputClass}>
              {question.versions.map((v) => (
                <option key={v.id} value={v.version}>
                  Version {v.version}
                </option>
              ))}
            </select>
          </div>
          <div className="flex min-w-28 flex-col gap-1">
            <label htmlFor="compare-b" className="text-label font-medium">
              Newer side
            </label>
            <select id="compare-b" name="b" defaultValue={b.version} className={inputClass}>
              {question.versions.map((v) => (
                <option key={v.id} value={v.version}>
                  Version {v.version}
                </option>
              ))}
            </select>
          </div>
          <Button type="submit" variant="outline" className="h-11 md:h-9">
            <GitCompareArrowsIcon aria-hidden />
            Compare
          </Button>
        </form>
      )}

      <section aria-labelledby="diff-heading" className="flex flex-col gap-3">
        <div className="flex flex-col gap-1">
          <h2 id="diff-heading" className="text-sm font-semibold">
            Version {a.version} and version {b.version}
          </h2>
          <p className="text-xs text-muted-foreground tabular">
            Prompt: {counts.prompt.removed} words removed, {counts.prompt.added} added · Guidance:{" "}
            {counts.guidance.removed} removed, {counts.guidance.added} added
          </p>
          <DiffLegend />
        </div>
        <VersionDiff
          before={a}
          after={b}
          beforeSide={{
            heading: (
              <h3 className="flex items-center gap-2 text-sm font-medium">
                <VersionBadge version={a.version} /> Older side
              </h3>
            ),
            meta: `Published ${formatDateTime(a.created_at)}`,
            footer: <BoundInterviews slug={workspace.slug} interviews={interviews} versionId={a.id} version={a.version} />,
          }}
          afterSide={{
            heading: (
              <h3 className="flex items-center gap-2 text-sm font-medium">
                <VersionBadge version={b.version} /> Newer side
              </h3>
            ),
            meta: `Published ${formatDateTime(b.created_at)}`,
            footer: <BoundInterviews slug={workspace.slug} interviews={interviews} versionId={b.id} version={b.version} />,
          }}
        />
      </section>
    </>
  );
}
