import type { ReactNode } from "react";
import { FileQuestionIcon, FileWarningIcon, ExternalLinkIcon } from "lucide-react";

import { EmptyState } from "@/components/product/empty-state";
import { SourceBadge } from "@/components/product/source-badge";
import { StatTile } from "@/components/product/stat-tile";
import { StatusIcon } from "@/components/product/status";
import { cn } from "@/lib/utils";

import {
  BUILD_MATCH_LABEL,
  compareBuild,
  countWords,
  durationMs,
  SUITE_COMMANDS,
  sourceLabel,
  totals,
  type EvidenceLoad,
  type EvidenceReport,
  type EvidenceSuite,
} from "../evidence";
import { formatDateTime, formatDuration, plural } from "../format";

export function EvidenceView({ load, buildCommit }: { load: EvidenceLoad; buildCommit: string | null }) {
  if (load.kind === "missing") return <NoReport />;
  if (load.kind === "invalid") return <InvalidReport problems={load.problems} />;
  return <Report report={load.report} buildCommit={buildCommit} />;
}

function Commands() {
  return (
    <div className="flex flex-col gap-2 rounded-xl border bg-card p-4 text-sm">
      <SourceBadge source="explanation" className="self-start" />
      <p>
        The page reads a recorded run from <code className="font-mono text-xs">evidence/latest.json</code> at the
        repository root. The suites it records run with these commands against the local Supabase stack:
      </p>
      <pre className="overflow-x-auto rounded-md bg-muted px-3 py-2 font-mono text-xs">
        <code>{SUITE_COMMANDS.map((c) => c.command).join("\n")}</code>
      </pre>
      <p className="text-muted-foreground">
        <code className="font-mono text-xs">pnpm evidence</code> runs them all and writes the report from each
        runner&apos;s own output. A report says whether it came from a local run or from CI, names its commit, and is
        never shown as a live result.
      </p>
    </div>
  );
}

function NoReport() {
  return (
    <div className="flex flex-col gap-4" data-testid="evidence-empty">
      <EmptyState
        icon={FileQuestionIcon}
        title="No recorded run yet"
        description="No test report has been recorded for this build, so no result is shown as passed."
      />
      <Commands />
    </div>
  );
}

function InvalidReport({ problems }: { problems: string[] }) {
  return (
    <div className="flex flex-col gap-4" data-testid="evidence-invalid">
      <EmptyState
        icon={FileWarningIcon}
        title="The recorded report could not be read"
        description="It does not match the expected format, so none of its counts are shown."
      />
      <ul className="flex flex-col gap-1 rounded-xl border bg-card p-4 text-sm">
        {problems.map((p) => (
          <li key={p}>
            <code className="font-mono text-xs break-all">{p}</code>
          </li>
        ))}
      </ul>
      <Commands />
    </div>
  );
}

function Report({ report, buildCommit }: { report: EvidenceReport; buildCommit: string | null }) {
  const match = compareBuild(report.commit, buildCommit);
  const sum = totals(report);
  const mutation = report.suites.find((s) => s.key === "mutation");
  const recorded = report.source === "ci" ? "recorded-ci" : "recorded-local";
  return (
    <div className="flex flex-col gap-6" data-testid="evidence-report">
      <section aria-labelledby="run-heading" className="flex flex-col gap-3 rounded-xl border bg-card p-4">
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="run-heading" className="text-sm font-semibold">
            {sourceLabel(report.source)}
          </h2>
          <SourceBadge
            source={recorded}
            detail={`commit ${report.commit_short}, ${formatDateTime(report.finished_at)} UTC`}
          />
        </div>
        <dl className="grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-2 lg:grid-cols-3">
          <Fact label="Commit">
            <code className="font-mono text-xs break-all" data-testid="evidence-commit">
              {report.commit}
            </code>
          </Fact>
          <Fact label="Branch">
            <code className="font-mono text-xs break-all">{report.branch}</code>
          </Fact>
          <Fact label="Working tree">
            <span data-testid="evidence-dirty" className="flex items-center gap-1.5">
              {report.dirty ? (
                <>
                  <StatusIcon status="error" className="size-3.5" /> Uncommitted changes were present
                </>
              ) : (
                "Clean, results belong to the commit"
              )}
            </span>
          </Fact>
          <Fact label="Recorded">
            {formatDateTime(report.started_at)} UTC, took {formatDuration(durationMs(report))}
          </Fact>
          <Fact label="Environment">
            Node {report.environment.node}, Postgres {report.environment.postgres}, {report.environment.os}
          </Fact>
          <Fact label="Compared with this build">
            <span data-testid="evidence-build-match" data-match={match}>
              {BUILD_MATCH_LABEL[match]}
            </span>
            <span className="block text-xs text-muted-foreground">
              {match === "unknown"
                ? "This build does not report its commit, so the two cannot be compared."
                : `This build is ${buildCommit?.slice(0, 7)}.`}
            </span>
          </Fact>
        </dl>
        {report.run_url ? (
          <a
            href={report.run_url}
            className="inline-flex min-h-11 items-center gap-1.5 self-start text-sm font-medium text-primary underline-offset-4 hover:underline md:min-h-0"
          >
            Open the CI run <ExternalLinkIcon aria-hidden className="size-3.5" />
          </a>
        ) : null}
      </section>

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4" data-testid="evidence-totals">
        <StatTile label="Tests passed" value={sum.passed} source="Recorded, all test suites" />
        <StatTile label="Tests failed" value={sum.failed} source="Recorded, all test suites" />
        <StatTile label="Tests skipped" value={sum.skipped} source="Recorded, all test suites" />
        {mutation ? (
          <StatTile
            label="Guards caught"
            value={`${mutation.passed} of ${mutation.passed + mutation.failed}`}
            source="Recorded mutation run"
          />
        ) : (
          <StatTile label="Guards caught" value="none" source="No mutation run recorded" />
        )}
      </div>

      <section aria-labelledby="suites-heading" className="flex flex-col gap-3">
        <h2 id="suites-heading" className="text-sm font-semibold">
          Suites ({report.suites.length})
        </h2>
        <ol className="flex flex-col gap-3">
          {report.suites.map((suite) => (
            <SuiteCard key={suite.key} suite={suite} />
          ))}
        </ol>
      </section>
    </div>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}

function SuiteCard({ suite }: { suite: EvidenceSuite }) {
  const words = countWords(suite.key);
  const failing = suite.failed > 0;
  return (
    <li
      data-suite={suite.key}
      className={cn("flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-3 md:p-4", failing && "border-danger/60")}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <StatusIcon status={failing ? "error" : suite.passed > 0 ? "pass" : "pending"} />
        <h3 className="text-sm font-medium">{suite.label}</h3>
        <code className="font-mono text-xs text-muted-foreground">{suite.command}</code>
        <span className="ml-auto text-xs text-muted-foreground tabular">{formatDuration(suite.duration_ms)}</span>
      </div>
      <p className="text-sm tabular" data-testid="suite-counts">
        <span className="font-medium">{suite.passed}</span> {words.passed},{" "}
        <span className="font-medium">{suite.failed}</span> {words.failed},{" "}
        <span className="font-medium">{suite.skipped}</span> skipped
      </p>
      {suite.notes ? <p className="text-sm text-muted-foreground">{suite.notes}</p> : null}
      {suite.failures && suite.failures.length > 0 ? (
        <ul aria-label={`${suite.label} failures`} className="flex flex-col gap-1.5 rounded-lg border border-danger/40 bg-danger/5 p-3 text-sm">
          {suite.failures.map((f, i) => (
            <li key={`${f.file}-${i}`} className="flex min-w-0 flex-col">
              <span className="font-medium break-words">{f.title}</span>
              <span className="font-mono text-xs break-all text-muted-foreground">{f.file}</span>
              {f.error ? <span className="font-mono text-xs break-words">{f.error}</span> : null}
            </li>
          ))}
        </ul>
      ) : null}
      {suite.files.length > 0 ? (
        <details className="group rounded-lg border" open={failing}>
          <summary className="flex min-h-11 cursor-pointer items-center px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-9">
            {plural(suite.files.length, "file")}
          </summary>
          <div className="overflow-x-auto border-t">
            <table className="w-full text-sm">
              <caption className="sr-only">{suite.label} per file</caption>
              <thead className="bg-muted/60 text-left text-xs text-muted-foreground">
                <tr>
                  <th scope="col" className="px-3 py-1.5 font-medium">
                    File
                  </th>
                  <th scope="col" className="px-3 py-1.5 text-right font-medium">
                    {words.passed[0].toUpperCase() + words.passed.slice(1)}
                  </th>
                  <th scope="col" className="px-3 py-1.5 text-right font-medium">
                    {words.failed[0].toUpperCase() + words.failed.slice(1)}
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {suite.files.map((file) => (
                  <tr key={file.name} className={cn(file.failed > 0 && "bg-danger/10")}>
                    <th scope="row" className="px-3 py-1.5 text-left font-mono text-xs font-normal break-all">
                      {file.name}
                    </th>
                    <td className="px-3 py-1.5 text-right tabular">{file.passed}</td>
                    <td className="px-3 py-1.5 text-right tabular">{file.failed}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      ) : null}
    </li>
  );
}
