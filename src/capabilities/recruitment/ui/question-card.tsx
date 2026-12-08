import type { ReactNode } from "react";
import Link from "next/link";
import { ChevronRightIcon, GitCompareArrowsIcon } from "lucide-react";

import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import type { LibraryQuestion } from "../server/queries";
import { VersionBadge } from "./common";
import { formatDateTime } from "./format";
import { PublishVersionForm } from "./forms";

export function Disclosure({
  summary,
  meta,
  children,
  className,
}: {
  summary: string;
  meta?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <details className={cn("group rounded-lg border", className)}>
      <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 rounded-lg px-3 py-1.5 text-sm outline-none select-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-9 [&::-webkit-details-marker]:hidden">
        <ChevronRightIcon
          aria-hidden
          className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90 motion-reduce:transition-none"
        />
        <span className="font-medium">{summary}</span>
        {meta ? <span className="text-xs text-muted-foreground tabular">{meta}</span> : null}
      </summary>
      <div className="border-t p-3">{children}</div>
    </details>
  );
}

export function QuestionCard({
  tenant,
  question,
  boundCounts,
}: {
  tenant: string;
  question: LibraryQuestion;
  /** Interviews bound to each version id. */
  boundCounts: Map<string, number>;
}) {
  const { current, versions } = question;
  const headingId = `q-${question.id}`;
  return (
    <article
      aria-labelledby={headingId}
      data-question={question.key}
      className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 id={headingId} className="font-mono text-sm font-semibold break-all">
          {question.key}
        </h3>
        <VersionBadge version={current.version} />
        <span className="text-xs text-muted-foreground">
          {versions.length === 1 ? "1 version" : `${versions.length} versions`}
          {question.templates.length > 0
            ? ` · in ${question.templates.map((t) => t.name).join(", ")}`
            : " · not in a template"}
        </span>
        {versions.length > 1 ? (
          <Link
            href={`/w/${tenant}/recruitment/questions/${question.id}/compare`}
            className={cn(buttonVariants({ variant: "ghost", size: "sm" }), "ml-auto h-11 md:h-7")}
          >
            <GitCompareArrowsIcon aria-hidden />
            Compare versions
          </Link>
        ) : null}
      </div>
      <div className="flex flex-col gap-1">
        <p className="max-w-3xl text-sm">{current.prompt}</p>
        {current.guidance ? (
          <p className="max-w-3xl text-xs text-muted-foreground">Guidance: {current.guidance}</p>
        ) : null}
      </div>
      <div className="flex flex-col gap-2">
        <Disclosure summary="Version history" meta={`${versions.length}`}>
          <ol className="flex flex-col divide-y">
            {[...versions].reverse().map((v) => (
              <li key={v.id} data-version={v.version} className="flex flex-col gap-1 py-2 first:pt-0 last:pb-0">
                <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground tabular">
                  <VersionBadge version={v.version} />
                  Published {formatDateTime(v.created_at)}
                  <span>
                    · {boundCounts.get(v.id) ?? 0} interview{boundCounts.get(v.id) === 1 ? "" : "s"} bound
                  </span>
                </span>
                <span className="text-sm">{v.prompt}</span>
                {v.guidance ? (
                  <span className="text-xs text-muted-foreground">Guidance: {v.guidance}</span>
                ) : null}
              </li>
            ))}
          </ol>
        </Disclosure>
        <Disclosure summary="Publish new version" meta={`v${current.version + 1}`}>
          <PublishVersionForm
            tenant={tenant}
            questionId={question.id}
            nextVersion={current.version + 1}
            prompt={current.prompt}
            guidance={current.guidance}
          />
        </Disclosure>
      </div>
    </article>
  );
}
