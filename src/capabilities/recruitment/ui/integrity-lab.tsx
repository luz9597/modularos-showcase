"use client";

import { useId, useState, useTransition } from "react";
import Link from "next/link";
import { PlayIcon, RotateCcwIcon, ShieldCheckIcon } from "lucide-react";

import { CheckList } from "@/components/product/check-list";
import { PayloadViewer } from "@/components/product/payload-viewer";
import { SourceBadge } from "@/components/product/source-badge";
import { StatusIcon } from "@/components/product/status";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import type { LabBinding, LabData, LabInterview, LabQuestion } from "../lab-data";
import {
  tryAnswerCompletedInterview,
  tryEditPublishedVersion,
  verifyIntegrity,
  type GuardOutcome,
  type VerifyResult,
} from "../server/lab-actions";
import { InterviewStatusBadge, VersionBadge } from "./common";
import { formatClock, formatDateTime } from "./format";
import { inputClass } from "./form-styles";
import { PublishVersionForm, StartInterviewForm } from "./forms";
import { INTEGRITY_INFO, RECRUITMENT_SQL, RECRUITMENT_TESTS } from "./integrity-info";
import { DiffLegend, VersionDiff } from "./version-diff";

interface Baseline extends LabBinding {
  interviewId: string;
  readAt: string;
  /** True when this snapshot was taken right before a publish in this session. */
  beforePublish: boolean;
}

type Run<T> = { status: "idle" } | { status: "running" } | { status: "done"; result: T };

function bindingOf(interview: LabInterview | undefined, questionId: string) {
  return interview?.bindings.find((b) => b.questionId === questionId);
}

/** Interviews that bound this question, newest first (the server sorts them). */
function interviewsFor(data: LabData, questionId: string) {
  return data.interviews.filter((i) => bindingOf(i, questionId));
}

/** Prefer a question that already has an interview on an older version (data-driven). */
function defaultQuestion(data: LabData): LabQuestion | undefined {
  return (
    data.questions.find((q) => {
      const latest = q.versions.at(-1)?.version ?? 0;
      return data.interviews.some((i) => {
        const b = bindingOf(i, q.id);
        return b && b.version < latest;
      });
    }) ?? data.questions[0]
  );
}

function Step({
  n,
  title,
  done,
  children,
  description,
}: {
  n: number;
  title: string;
  done?: boolean;
  description?: string;
  children: React.ReactNode;
}) {
  return (
    <li className="relative flex gap-3">
      <div className="flex flex-col items-center">
        <span className="flex size-6 shrink-0 items-center justify-center rounded-full border bg-card text-xs font-medium tabular">
          {done ? <StatusIcon status="pass" className="size-3.5" /> : n}
        </span>
        <span aria-hidden className="w-px flex-1 bg-border" />
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-2 pb-6">
        <h3 className="flex min-h-6 items-center gap-2 text-sm font-medium">
          <span className="sr-only">Step {n}: </span>
          {title}
          {done ? <span className="sr-only">(done in this session)</span> : null}
        </h3>
        {description ? <p className="text-sm text-muted-foreground">{description}</p> : null}
        {children}
      </div>
    </li>
  );
}

function InterviewSelect({
  id,
  label,
  value,
  options,
  questionId,
  onChange,
}: {
  id: string;
  label: string;
  value: string | undefined;
  options: LabInterview[];
  questionId: string;
  onChange: (value: string) => void;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <label htmlFor={id} className="text-label font-medium">
        {label}
      </label>
      <select id={id} value={value ?? ""} onChange={(e) => onChange(e.target.value)} className={inputClass}>
        {value ? null : <option value="">None yet</option>}
        {options.map((i) => (
          <option key={i.id} value={i.id}>
            {i.candidate} · v{bindingOf(i, questionId)?.version} · {i.status === "completed" ? "completed" : "in progress"} ·{" "}
            {formatDateTime(i.startedAt)}
          </option>
        ))}
      </select>
    </div>
  );
}

export function IntegrityLab({ data }: { data: LabData }) {
  const uid = useId();
  const [questionId, setQuestionId] = useState(() => defaultQuestion(data)?.id ?? "");
  const [snapshots, setSnapshots] = useState<Record<string, Baseline>>({});
  const [published, setPublished] = useState<{ version: number; at: string } | null>(null);
  const [started, setStarted] = useState<{ interviewId: string; at: string } | null>(null);
  const [earlierPick, setEarlierPick] = useState<string | null>(null);
  const [laterPick, setLaterPick] = useState<string | null>(null);
  const [verify, setVerify] = useState<Run<VerifyResult>>({ status: "idle" });
  const [editGuard, setEditGuard] = useState<Run<GuardOutcome>>({ status: "idle" });
  const [answerGuard, setAnswerGuard] = useState<Run<GuardOutcome>>({ status: "idle" });
  const [busy, startTransition] = useTransition();

  const question = data.questions.find((q) => q.id === questionId);
  if (!question) return null;
  const latest = question.versions.at(-1)!;
  const candidates = interviewsFor(data, question.id);

  // Earlier: the chosen one, else the newest interview on an older version, else the oldest.
  const earlier =
    candidates.find((i) => i.id === earlierPick) ??
    candidates.find((i) => (bindingOf(i, question.id)?.version ?? 0) < latest.version) ??
    candidates.at(-1);
  // Later: the chosen one, else the one started here, else the newest on the latest version.
  const laterOptions = candidates.filter((i) => i.id !== earlier?.id);
  const later =
    laterOptions.find((i) => i.id === laterPick) ??
    laterOptions.find((i) => i.id === started?.interviewId) ??
    laterOptions.find((i) => bindingOf(i, question.id)?.versionId === latest.id);
  const earlierBinding = bindingOf(earlier, question.id);
  const laterBinding = bindingOf(later, question.id);

  const baselineKey = earlier ? `${earlier.id}:${question.id}` : "";
  const baseline: Baseline | undefined =
    snapshots[baselineKey] ??
    (earlier && earlierBinding
      ? { ...earlierBinding, interviewId: earlier.id, readAt: data.readAt, beforePublish: false }
      : undefined);

  function chooseQuestion(id: string) {
    setQuestionId(id);
    setEarlierPick(null);
    setLaterPick(null);
    setVerify({ status: "idle" });
    setEditGuard({ status: "idle" });
  }

  /** Keeps the bindings as read before the publish, so Verify compares against them. */
  function snapshotBeforePublish() {
    setSnapshots((previous) => {
      const next = { ...previous };
      for (const interview of candidates) {
        const b = bindingOf(interview, question!.id);
        const key = `${interview.id}:${question!.id}`;
        if (b && !next[key]) {
          next[key] = { ...b, interviewId: interview.id, readAt: data.readAt, beforePublish: true };
        }
      }
      return next;
    });
  }

  function runVerify() {
    if (!baseline || !later) return;
    setVerify({ status: "running" });
    startTransition(async () => {
      const result = await verifyIntegrity({
        tenant: data.tenant,
        questionId: question!.id,
        earlier: {
          interviewId: baseline.interviewId,
          versionId: baseline.versionId,
          version: baseline.version,
          prompt: baseline.prompt,
          guidance: baseline.guidance,
        },
        laterInterviewId: later.id,
      });
      setVerify({ status: "done", result });
    });
  }

  // Guard targets come from the data on screen: the earlier version, and a completed interview.
  const editTarget = earlierBinding ?? bindingOf(candidates.at(-1), question.id);
  const completed =
    (earlier?.status === "completed" ? earlier : undefined) ??
    data.interviews.find((i) => i.status === "completed");
  const answerTarget = completed
    ? (bindingOf(completed, question.id) ?? completed.bindings[0])
    : undefined;

  function runEditGuard() {
    if (!editTarget) return;
    setEditGuard({ status: "running" });
    startTransition(async () => {
      const result = await tryEditPublishedVersion({ tenant: data.tenant, versionId: editTarget.versionId });
      setEditGuard({ status: "done", result });
    });
  }

  function runAnswerGuard() {
    if (!answerTarget) return;
    setAnswerGuard({ status: "running" });
    startTransition(async () => {
      const result = await tryAnswerCompletedInterview({
        tenant: data.tenant,
        interviewQuestionId: answerTarget.interviewQuestionId,
      });
      setAnswerGuard({ status: "done", result });
    });
  }

  const templatesForQuestion = data.templates.filter((t) => question.templateIds.includes(t.id));

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="flex min-w-0 flex-col gap-6">
        <section aria-labelledby={`${uid}-journey`} className="flex min-w-0 flex-col gap-3">
          <h2 id={`${uid}-journey`} className="text-sm font-semibold">
            Publish, start, compare, verify
          </h2>
          <ol className="flex flex-col">
            <Step n={1} title="Pick a question">
              <div className="flex max-w-md flex-col gap-1">
                <label htmlFor={`${uid}-question`} className="text-label font-medium">
                  Question
                </label>
                <select
                  id={`${uid}-question`}
                  value={question.id}
                  onChange={(e) => chooseQuestion(e.target.value)}
                  className={cn(inputClass, "font-mono")}
                >
                  {data.questions.map((q) => (
                    <option key={q.id} value={q.id}>
                      {q.key} · v{q.versions.at(-1)?.version}
                    </option>
                  ))}
                </select>
              </div>
              <p className="flex flex-wrap items-center gap-2 text-sm">
                Latest is <VersionBadge version={latest.version} />
                <span className="text-muted-foreground">
                  · {candidates.length} interview{candidates.length === 1 ? "" : "s"} bound to some version of it
                </span>
              </p>
            </Step>

            <Step
              n={2}
              title={`Publish version ${latest.version + 1}`}
              done={published !== null}
              description="Adds a new immutable row. Change a few words to see them in the diff."
            >
              <div className="rounded-xl border bg-card p-4">
                <PublishVersionForm
                  key={question.id}
                  tenant={data.tenant}
                  questionId={question.id}
                  nextVersion={latest.version + 1}
                  prompt={latest.prompt}
                  guidance={latest.guidance}
                  onSubmit={snapshotBeforePublish}
                  onPublished={(state) =>
                    setPublished({ version: state.version ?? latest.version + 1, at: state.at ?? "" })
                  }
                />
              </div>
            </Step>

            <Step
              n={3}
              title="Start a new interview"
              done={started !== null}
              description={`It binds the latest version of every template question now, so this question at v${latest.version}.`}
            >
              {data.candidates.length > 0 && templatesForQuestion.length > 0 ? (
                <div className="rounded-xl border bg-card p-4">
                  <StartInterviewForm
                    tenant={data.tenant}
                    open="stay"
                    showExtra={false}
                    candidates={data.candidates}
                    templates={templatesForQuestion.map((t) => ({ id: t.id, label: t.name }))}
                    onStarted={(state) => {
                      if (state.id) {
                        setStarted({ interviewId: state.id, at: state.at ?? "" });
                        setLaterPick(state.id);
                        setVerify({ status: "idle" });
                      }
                    }}
                  />
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">
                  This workspace needs a candidate and a template that includes this question.
                </p>
              )}
            </Step>

            <Step
              n={4}
              title="Compare the two interviews"
              description="What each interview is bound to, as read from the database for this page."
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <InterviewSelect
                  id={`${uid}-earlier`}
                  label="Earlier interview"
                  value={earlier?.id}
                  options={candidates}
                  questionId={question.id}
                  onChange={(v) => {
                    setEarlierPick(v);
                    setVerify({ status: "idle" });
                  }}
                />
                <InterviewSelect
                  id={`${uid}-later`}
                  label="Later interview"
                  value={later?.id}
                  options={laterOptions}
                  questionId={question.id}
                  onChange={(v) => {
                    setLaterPick(v);
                    setVerify({ status: "idle" });
                  }}
                />
              </div>
              {earlier && earlierBinding && later && laterBinding ? (
                <div className="flex flex-col gap-2" data-testid="integrity-compare">
                  <DiffLegend />
                  <VersionDiff
                    before={earlierBinding}
                    after={laterBinding}
                    beforeSide={{
                      heading: <SideHeading interview={earlier} binding={earlierBinding} />,
                      meta: `Started ${formatDateTime(earlier.startedAt)} UTC`,
                    }}
                    afterSide={{
                      heading: <SideHeading interview={later} binding={laterBinding} />,
                      meta: `Started ${formatDateTime(later.startedAt)} UTC`,
                    }}
                  />
                </div>
              ) : (
                <p className="rounded-xl border border-dashed bg-card px-4 py-5 text-sm text-muted-foreground">
                  {earlier
                    ? "There is no second interview on this question yet. Start one in step 3."
                    : "No interview has bound this question yet. Start one in step 3, publish a version, then start another."}
                </p>
              )}
            </Step>

            <Step
              n={5}
              title="Verify against the database"
              description="Reads both interviews again with a fresh query and checks them against the baseline."
            >
              {baseline && later ? (
                <>
                  <p className="text-xs text-muted-foreground">
                    Baseline: {earlier?.candidate}&apos;s binding to v{baseline.version}, read at{" "}
                    <span className="tabular">{formatClock(baseline.readAt)}</span> UTC
                    {baseline.beforePublish ? ", before you published a new version." : ", when this page loaded."}
                  </p>
                  <div>
                    <Button onClick={runVerify} disabled={busy} className="h-11 md:h-8">
                      {verify.status === "done" ? <RotateCcwIcon aria-hidden /> : <ShieldCheckIcon aria-hidden />}
                      {verify.status === "done" ? "Verify again" : "Verify"}
                    </Button>
                  </div>
                </>
              ) : (
                <p className="text-sm text-muted-foreground">Verify needs two interviews on this question.</p>
              )}
              <div aria-live="polite" aria-busy={verify.status === "running"} className="flex flex-col gap-2">
                {verify.status === "running" ? (
                  <p className="flex items-center gap-2 text-sm">
                    <StatusIcon status="running" /> Reading from the database
                  </p>
                ) : null}
                {verify.status === "done" ? <VerifyView result={verify.result} /> : null}
              </div>
            </Step>
          </ol>
        </section>

        <section aria-labelledby={`${uid}-guards`} className="flex min-w-0 flex-col gap-3">
          <div className="flex flex-col gap-1">
            <h2 id={`${uid}-guards`} className="text-sm font-semibold">
              Try to break it
            </h2>
            <p className="max-w-3xl text-sm text-muted-foreground">
              Each attempt runs only when you press its button, through your own session (publishable key
              and your JWT). The result is whatever the database answered.
            </p>
          </div>
          <div className="grid gap-3">
            <GuardCard
              title="Edit a published version"
              target={
                editTarget ? (
                  <>
                    UPDATE question_versions SET prompt = … WHERE id = <code className="font-mono">{editTarget.versionId.slice(0, 8)}</code>{" "}
                    ({question.key} v{editTarget.version})
                  </>
                ) : null
              }
              expected="Expected: refused. The trigger raises MO006 for any role allowed to write."
              run={editGuard}
              onRun={runEditGuard}
              busy={busy}
              explain={(r) => (r.response.code === "42501" ? <PrivilegesExplanation /> : null)}
              testId="guard-edit-version"
            />
            <GuardCard
              title="Answer a completed interview"
              target={
                completed && answerTarget ? (
                  <>
                    record_answer on question {answerTarget.position} of {completed.candidate}&apos;s completed interview
                  </>
                ) : null
              }
              missing={
                <>
                  No completed interview in this workspace yet.{" "}
                  <Link
                    href={`/w/${data.tenant}/recruitment/interviews`}
                    className="font-medium text-primary underline-offset-4 hover:underline"
                  >
                    Complete one
                  </Link>
                  , then run this check.
                </>
              }
              expected="Expected: refused with MO007 by the answers trigger."
              run={answerGuard}
              onRun={runAnswerGuard}
              busy={busy}
              testId="guard-answer-completed"
            />
          </div>
        </section>
      </div>

      <aside aria-labelledby={`${uid}-why`} className="flex min-w-0 flex-col gap-3">
        <h2 id={`${uid}-why`} className="text-sm font-semibold">
          Why it matters
        </h2>
        <div className="flex flex-col gap-3 rounded-xl border bg-card p-4 text-sm">
          <SourceBadge source="explanation" className="self-start" />
          <p>{INTEGRITY_INFO.why}</p>
          <div>
            <p className="text-xs font-medium text-muted-foreground">Invariant</p>
            <p>{INTEGRITY_INFO.invariant}</p>
          </div>
          <div className="flex flex-col gap-2">
            <p className="text-xs font-medium text-muted-foreground">Enforced in</p>
            <ul className="flex flex-col gap-2.5">
              {INTEGRITY_INFO.enforcedBy.map((e) => (
                <li key={e.name} className="flex flex-col gap-0.5">
                  <code className="font-mono text-xs font-medium break-all">{e.name}</code>
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-md border px-1 text-[0.6875rem] text-muted-foreground">{e.kind}</span>
                    {e.code ? <code className="rounded-sm bg-muted px-1 text-[0.6875rem]">{e.code}</code> : null}
                  </span>
                  <span className="text-muted-foreground">{e.note}</span>
                </li>
              ))}
            </ul>
            <p className="flex flex-col gap-0.5 text-xs text-muted-foreground">
              <span>Defined in</span>
              <code className="font-mono text-[0.6875rem] break-all">{RECRUITMENT_SQL}</code>
              <span>Tested in</span>
              <code className="font-mono text-[0.6875rem] break-all">{RECRUITMENT_TESTS}</code>
            </p>
          </div>
        </div>
      </aside>
    </div>
  );
}

function SideHeading({ interview, binding }: { interview: LabInterview; binding: LabBinding }) {
  return (
    <h4 className="flex flex-wrap items-center gap-2 text-sm font-medium">
      {interview.candidate}
      <VersionBadge version={binding.version} />
      <InterviewStatusBadge status={interview.status} />
    </h4>
  );
}

function VerifyView({ result }: { result: VerifyResult }) {
  if (!result.ok) {
    return (
      <div role="alert" className="flex flex-col gap-1 rounded-xl border border-danger/40 bg-card px-4 py-3 text-sm">
        <p className="flex items-center gap-2 font-medium">
          <StatusIcon status="error" /> The read failed
        </p>
        <p className="text-muted-foreground">
          {result.message}
          {result.code ? ` (${result.code})` : ""}. This is a request error, not a verdict.
        </p>
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-3" data-testid="verify-result">
      <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <SourceBadge source="run-now" detail={`read at ${formatClock(result.readAt)} UTC`} />
        Fresh query as your session, not page state
      </p>
      <CheckList items={result.checks} />
      <div className="grid gap-2 sm:grid-cols-2">
        {[
          { label: "Earlier interview, now", b: result.earlier },
          { label: "Later interview, now", b: result.later },
        ].map(({ label, b }) => (
          <div key={label} className="flex min-w-0 flex-col gap-1 rounded-lg border bg-background p-3">
            <p className="text-xs font-medium text-muted-foreground">{label}</p>
            {b ? (
              <>
                <p className="flex items-center gap-2 text-sm">
                  Bound to <VersionBadge version={b.version} />
                  <code className="truncate font-mono text-[0.6875rem] text-muted-foreground">{b.versionId}</code>
                </p>
                <p className="text-sm break-words">{b.prompt}</p>
              </>
            ) : (
              <p className="text-sm text-muted-foreground">No binding found.</p>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

function PrivilegesExplanation() {
  return (
    <div className="flex flex-col gap-1.5 rounded-lg border bg-background p-3 text-sm">
      <SourceBadge source="explanation" className="self-start" />
      <p>
        Postgres refused this before the trigger could run: your role has SELECT only on{" "}
        <code className="font-mono text-xs">question_versions</code>, so the privilege check failed with
        42501. That is the first layer.
      </p>
      <p className="text-muted-foreground">
        The second layer, the trigger <code className="font-mono text-xs">question_versions_immutable</code>,
        raises MO006 for roles that may write, including the service role. It cannot be reached from a
        visitor session, so this page does not claim to have run it; the pgTAP suite in{" "}
        <code className="font-mono text-xs break-all">{RECRUITMENT_TESTS}</code> covers it.
      </p>
    </div>
  );
}

function GuardCard({
  title,
  target,
  missing,
  expected,
  run,
  onRun,
  busy,
  explain,
  testId,
}: {
  title: string;
  target: React.ReactNode;
  missing?: React.ReactNode;
  expected: string;
  run: Run<GuardOutcome>;
  onRun: () => void;
  busy: boolean;
  explain?: (result: Extract<GuardOutcome, { ok: true }>) => React.ReactNode;
  testId: string;
}) {
  const id = useId();
  return (
    <article
      aria-labelledby={id}
      data-testid={testId}
      data-state={run.status}
      className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <h3 id={id} className="text-sm font-medium">
          {title}
        </h3>
        {target ? (
          <Button variant="outline" onClick={onRun} disabled={busy} className="h-11 md:h-8">
            {run.status === "done" ? <RotateCcwIcon aria-hidden /> : <PlayIcon aria-hidden />}
            {run.status === "done" ? "Run again" : "Run"}
            <span className="sr-only">: {title}</span>
          </Button>
        ) : null}
      </div>
      <p className="text-xs break-words text-muted-foreground">{target ?? missing}</p>
      <p className="text-xs text-muted-foreground">{expected}</p>
      <div aria-live="polite" aria-busy={run.status === "running"} className="flex flex-col gap-2">
        {run.status === "idle" ? <p className="text-sm text-muted-foreground">Not run yet in this session.</p> : null}
        {run.status === "running" ? (
          <p className="flex items-center gap-2 text-sm">
            <StatusIcon status="running" /> Running
          </p>
        ) : null}
        {run.status === "done" && !run.result.ok ? (
          <p role="alert" className="flex items-center gap-2 text-sm">
            <StatusIcon status="error" /> {run.result.message} This is a request error, not a verdict.
          </p>
        ) : null}
        {run.status === "done" && run.result.ok ? (
          <>
            <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <SourceBadge source="run-now" detail={`at ${formatClock(run.result.ranAt)} UTC`} />
              Database answered{" "}
              <code className="rounded-sm bg-muted px-1 font-mono text-foreground" data-testid="guard-code">
                {run.result.response.code ?? "no error"}
              </code>
            </p>
            <CheckList items={run.result.checks} />
            {explain?.(run.result)}
            <PayloadViewer value={run.result.response} label="Response from the database" />
          </>
        ) : null}
      </div>
    </article>
  );
}
