"use client";

import { useState, useTransition } from "react";
import { PanelRightCloseIcon, PanelRightOpenIcon, PlayIcon, RotateCcwIcon } from "lucide-react";

import {
  DemoInboundError,
  runScenario,
  SCENARIOS,
  type ScenarioId,
  type ScenarioResult,
} from "@/capabilities/messaging/demo-inbound";
import { PayloadViewer } from "@/components/product/payload-viewer";
import { SourceBadge } from "@/components/product/source-badge";
import { StatusIcon, type Status } from "@/components/product/status";
import { TraceTimeline, type TraceStage } from "@/components/product/trace-timeline";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/browser";
import { cn } from "@/lib/utils";

import { decisionLabel } from "./labels";
import { SCENARIO_INFO } from "./scenario-info";
import { bookingStages, isBlocked } from "./turn-stages";

type RunState =
  | { status: "idle" }
  | { status: "running" }
  | { status: "done"; result: ScenarioResult }
  | { status: "error"; message: string };

type Step = ScenarioResult["steps"][number];

/** One line verdict for the scenario list. Shown only after a run in this session. */
function summarize(result: ScenarioResult): { status: Status; label: string } {
  const guarded = result.steps.some(
    (step) =>
      isBlocked(step.booking) ||
      step.routing.decision !== "routed" ||
      step.booking?.prepare.status === "already_processed",
  );
  return guarded ? { status: "blocked", label: "Guard held" } : { status: "pass", label: "Completed" };
}

function customerText(step: Step): string | undefined {
  const n = step.routing.normalized;
  return n?.text ?? n?.reply_title;
}

function stepStages(step: Step, index: number): TraceStage[] {
  const routed = step.routing.decision === "routed";
  const text = customerText(step);
  const inbound: TraceStage = {
    id: `s${index}-inbound`,
    title: "Inbound event",
    status: routed ? "pass" : "blocked",
    layer: routed ? undefined : "Constraint",
    description: text ? `Customer: “${text}”` : undefined,
    children: (
      <div className="flex flex-col gap-2">
        <p className="text-sm">
          Routing: <code className="rounded-sm bg-muted px-1 font-mono text-xs">{step.routing.decision}</code>{" "}
          <span className="text-muted-foreground">{decisionLabel(step.routing.decision)}</span>
        </p>
        {step.routing.payload ? (
          <PayloadViewer value={step.routing.payload} label="WhatsApp payload" />
        ) : null}
      </div>
    ),
  };
  return [
    inbound,
    ...(step.booking
      ? bookingStages(step.booking, { customerText: text, idPrefix: `s${index}` })
      : []),
  ];
}

const PENDING_STAGES: TraceStage[] = [
  "Inbound event",
  "Authoritative state",
  "Candidates sent to the model",
  "Model output",
  "Validation",
  "Outcome",
].map((title, i) => ({ id: `pending-${i}`, title, status: i === 0 ? "running" : "pending" }));

export function SafetyLab({ tenantSlug }: { tenantSlug: string }) {
  const [runs, setRuns] = useState<Record<ScenarioId, RunState>>(
    () => Object.fromEntries(SCENARIOS.map((id) => [id, { status: "idle" }])) as Record<ScenarioId, RunState>,
  );
  const [selected, setSelected] = useState<ScenarioId>(SCENARIOS[0]);
  const [showExplanation, setShowExplanation] = useState(true);
  const [busy, startTransition] = useTransition();

  const setRun = (id: ScenarioId, state: RunState) =>
    setRuns((previous) => ({ ...previous, [id]: state }));

  async function execute(id: ScenarioId) {
    setRun(id, { status: "running" });
    try {
      const result = await runScenario(createClient(), id, tenantSlug);
      setRun(id, { status: "done", result });
    } catch (e) {
      setRun(id, {
        status: "error",
        message: e instanceof DemoInboundError ? e.message : "The request failed.",
      });
    }
  }

  function runOne(id: ScenarioId) {
    setSelected(id);
    startTransition(() => execute(id));
  }

  function runAll() {
    startTransition(async () => {
      // One at a time: scenarios change shared slots in the sandbox.
      for (const id of SCENARIOS) {
        setSelected(id);
        await execute(id);
      }
    });
  }

  const info = SCENARIO_INFO[selected];
  const run = runs[selected];
  const index = SCENARIOS.indexOf(selected);

  return (
    <div
      className={cn(
        // Below xl: scenario select, trace, explanation, stacked. xl: the list with the
        // explanation under it, next to the trace. 2xl: three columns, as designed.
        "grid gap-4 xl:grid-cols-[17.5rem_minmax(0,1fr)] xl:grid-rows-[auto_1fr]",
        showExplanation && "2xl:grid-cols-[17.5rem_minmax(0,1fr)_20rem]",
      )}
    >
      {/* Scenario list (lg and up) or select (below lg) */}
      <section aria-labelledby="scenarios-heading" className="flex min-w-0 flex-col gap-2 xl:col-start-1 xl:row-start-1">
        <div className="flex items-center justify-between gap-2">
          <h2 id="scenarios-heading" className="text-sm font-semibold">
            Scenarios
          </h2>
          <Button onClick={runAll} disabled={busy} className="h-11 md:h-8">
            <PlayIcon aria-hidden />
            Run all
          </Button>
        </div>
        <div className="flex gap-2 xl:hidden">
          <label htmlFor="scenario-select" className="sr-only">
            Scenario
          </label>
          <select
            id="scenario-select"
            value={selected}
            onChange={(e) => setSelected(e.target.value as ScenarioId)}
            className="h-11 min-w-0 flex-1 rounded-lg border border-input bg-card px-2.5 text-sm"
          >
            {SCENARIOS.map((id, i) => {
              const state = runs[id];
              const verdict = state.status === "done" ? ` (${summarize(state.result).label})` : state.status === "error" ? " (Error)" : "";
              return (
                <option key={id} value={id}>
                  {i + 1}. {SCENARIO_INFO[id].title}
                  {verdict}
                </option>
              );
            })}
          </select>
        </div>
        <ol className="hidden flex-col divide-y rounded-xl border bg-card xl:flex">
          {SCENARIOS.map((id, i) => {
            const state = runs[id];
            const verdict = state.status === "done" ? summarize(state.result) : null;
            return (
              <li
                key={id}
                data-scenario={id}
                data-state={state.status}
                className={cn("flex items-start gap-1 p-1", id === selected && "bg-muted/60")}
              >
                <button
                  type="button"
                  onClick={() => setSelected(id)}
                  aria-current={id === selected ? "true" : undefined}
                  className="flex min-w-0 flex-1 flex-col gap-0.5 rounded-lg px-2 py-1.5 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <span className="text-sm font-medium">
                    <span className="text-muted-foreground tabular">{i + 1}.</span> {SCENARIO_INFO[id].title}
                  </span>
                  <span className="text-xs text-muted-foreground">{SCENARIO_INFO[id].attack}</span>
                  {state.status === "running" ? (
                    <span className="flex items-center gap-1.5 text-xs">
                      <StatusIcon status="running" className="size-3.5" /> Running
                    </span>
                  ) : verdict ? (
                    <span className="flex items-center gap-1.5 text-xs font-medium" data-testid="scenario-verdict">
                      <StatusIcon status={verdict.status} className="size-3.5" /> {verdict.label}
                    </span>
                  ) : state.status === "error" ? (
                    <span className="flex items-center gap-1.5 text-xs font-medium">
                      <StatusIcon status="error" className="size-3.5" /> Error
                    </span>
                  ) : null}
                </button>
                <Button
                  variant="ghost"
                  size="icon"
                  disabled={busy}
                  onClick={() => runOne(id)}
                  aria-label={`Run scenario ${i + 1}: ${SCENARIO_INFO[id].title}`}
                >
                  <PlayIcon aria-hidden />
                </Button>
              </li>
            );
          })}
        </ol>
      </section>

      {/* Trace */}
      <section
        aria-labelledby="trace-heading"
        className="flex min-w-0 flex-col gap-3 xl:col-start-2 xl:row-span-2 xl:row-start-1"
      >
        <div className="flex flex-wrap items-center gap-2">
          <h2 id="trace-heading" className="text-sm font-semibold">
            <span className="text-muted-foreground tabular">{index + 1}.</span> {info.title}
          </h2>
          <span className="ml-auto flex gap-2">
            <Button
              variant="outline"
              onClick={() => runOne(selected)}
              disabled={busy}
              className="h-11 md:h-8"
            >
              {run.status === "idle" ? <PlayIcon aria-hidden /> : <RotateCcwIcon aria-hidden />}
              {run.status === "idle" ? "Run" : "Run again"}
            </Button>
            <Button
              variant="ghost"
              onClick={() => setShowExplanation((v) => !v)}
              className="hidden 2xl:inline-flex"
              aria-expanded={showExplanation}
              aria-controls="scenario-explanation"
            >
              {showExplanation ? <PanelRightCloseIcon aria-hidden /> : <PanelRightOpenIcon aria-hidden />}
              {showExplanation ? "Hide explanation" : "Show explanation"}
            </Button>
          </span>
        </div>

        <div aria-live="polite" aria-busy={run.status === "running"} className="flex flex-col gap-4">
          {run.status === "idle" ? (
            <div className="rounded-xl border border-dashed bg-card px-4 py-5 text-sm">
              <p className="font-medium">{info.attack}</p>
              <p className="text-muted-foreground">
                Not run yet in this session. Run it to drive the real pipeline in your sandbox.
              </p>
            </div>
          ) : null}
          {run.status === "running" ? <TraceTimeline label="Running" stages={PENDING_STAGES} /> : null}
          {run.status === "error" ? (
            <div role="alert" className="flex flex-col items-start gap-2 rounded-xl border border-danger/40 bg-card px-4 py-3 text-sm">
              <p className="flex items-center gap-2 font-medium">
                <StatusIcon status="error" /> The run failed
              </p>
              <p className="text-muted-foreground">
                {run.message} This is a request error, not a blocked check.
              </p>
              <Button variant="outline" onClick={() => runOne(selected)} disabled={busy} className="h-11 md:h-8">
                <RotateCcwIcon aria-hidden /> Retry
              </Button>
            </div>
          ) : null}
          {run.status === "done" ? (
            <>
              <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <SourceBadge source="run-now" /> In your sandbox, as customer{" "}
                <code className="font-mono">+{run.result.customer}</code>
              </p>
              {run.result.steps.map((step, i) => (
                <article
                  key={i}
                  aria-labelledby={`step-${i}`}
                  className="flex flex-col gap-3 rounded-xl border bg-background p-3 md:p-4"
                >
                  <h3 id={`step-${i}`} className="text-sm font-medium">
                    <span className="text-muted-foreground tabular">Step {i + 1}.</span> {step.label}
                  </h3>
                  <TraceTimeline label={`Step ${i + 1} trace`} stages={stepStages(step, i)} />
                </article>
              ))}
            </>
          ) : null}
        </div>
      </section>

      {/* Explanation */}
      <aside
        id="scenario-explanation"
        aria-labelledby="explanation-heading"
        className={cn(
          "flex min-w-0 flex-col gap-3 xl:col-start-1 xl:row-start-2 xl:self-start",
          "2xl:col-start-3 2xl:row-span-2 2xl:row-start-1",
          !showExplanation && "2xl:hidden",
        )}
      >
        <h2 id="explanation-heading" className="text-sm font-semibold">
          Why it matters
        </h2>
        <div className="flex flex-col gap-3 rounded-xl border bg-card p-4 text-sm">
          <p>{info.why}</p>
          <div>
            <p className="text-xs font-medium text-muted-foreground">Invariant</p>
            <p>{info.invariant}</p>
          </div>
          <div className="flex flex-col gap-2">
            <p className="text-xs font-medium text-muted-foreground">Enforced in</p>
            <ul className="flex flex-col gap-2.5">
              {info.enforcedBy.map((e) => (
                <li key={e.name} className="flex flex-col gap-0.5">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <code className="font-mono text-xs font-medium">{e.name}</code>
                    <span className="rounded-md border px-1 text-[0.6875rem] text-muted-foreground">{e.kind}</span>
                  </span>
                  <span className="text-muted-foreground">{e.note}</span>
                  <code className="font-mono text-[0.6875rem] break-all text-muted-foreground">{e.file}</code>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </aside>
    </div>
  );
}
