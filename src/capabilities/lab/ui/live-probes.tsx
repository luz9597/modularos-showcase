"use client";

import { useId, useState, useTransition } from "react";
import Link from "next/link";
import { MessageSquarePlusIcon, PlayIcon, RotateCcwIcon, TriangleAlertIcon, Undo2Icon } from "lucide-react";

import { LayerBadge } from "@/components/product/check-list";
import { SourceBadge } from "@/components/product/source-badge";
import { StatusIcon } from "@/components/product/status";
import { Button, buttonVariants } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/browser";
import { cn } from "@/lib/utils";

import { formatClock, plural } from "../format";
import { LabProbeError, runProbes, type ProbeOutcome, type ProbeRun } from "../probe-client";
import type { LabPersona, LabTenant } from "../schema";
import { VerdictBadge } from "./verdict";

type RunState =
  | { status: "idle" }
  | { status: "running" }
  | { status: "done"; run: ProbeRun }
  | { status: "error"; message: string };

const selectClass =
  "h-11 w-full min-w-0 rounded-lg border border-input bg-card px-2.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-9";

function firstOther(tenants: LabTenant[], tenantId: string | undefined): string {
  return tenants.find((t) => t.tenant_id !== tenantId)?.tenant_id ?? "";
}

export function LiveProbes({
  personas,
  tenants,
  defaultPersonaId,
}: {
  personas: LabPersona[];
  tenants: LabTenant[];
  defaultPersonaId: string;
}) {
  const ids = useId();
  const [personaId, setPersonaId] = useState(defaultPersonaId);
  const persona = personas.find((p) => p.principal_id === personaId);
  const targets = tenants.filter((t) => t.tenant_id !== persona?.tenant_id);
  const [targetId, setTargetId] = useState(() => firstOther(tenants, persona?.tenant_id));
  const [state, setState] = useState<RunState>({ status: "idle" });
  const [busy, startTransition] = useTransition();

  function choosePersona(id: string) {
    setPersonaId(id);
    const next = personas.find((p) => p.principal_id === id);
    if (!next || next.tenant_id === targetId) setTargetId(firstOther(tenants, next?.tenant_id));
  }

  function run() {
    if (!persona || !targetId) return;
    setState({ status: "running" });
    startTransition(async () => {
      try {
        const result = await runProbes(createClient(), persona.principal_id, targetId);
        setState({ status: "done", run: result });
      } catch (e) {
        setState({
          status: "error",
          message: e instanceof LabProbeError ? e.message : "The request failed.",
        });
      }
    });
  }

  const canRun = Boolean(persona && targetId) && !busy;

  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-1 gap-3 rounded-xl border bg-card p-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto] md:items-end">
        <div className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor={`${ids}-persona`} className="text-xs font-medium text-muted-foreground">
            Run as staff persona
          </label>
          <select
            id={`${ids}-persona`}
            value={personaId}
            onChange={(e) => choosePersona(e.target.value)}
            className={selectClass}
          >
            {personas.map((p) => (
              <option key={p.principal_id} value={p.principal_id}>
                {p.display_name}
              </option>
            ))}
          </select>
        </div>
        <div className="flex min-w-0 flex-col gap-1.5">
          <label htmlFor={`${ids}-target`} className="text-xs font-medium text-muted-foreground">
            Target business
          </label>
          <select
            id={`${ids}-target`}
            value={targetId}
            onChange={(e) => setTargetId(e.target.value)}
            className={selectClass}
          >
            {targets.map((t) => (
              <option key={t.tenant_id} value={t.tenant_id}>
                {t.name}
              </option>
            ))}
          </select>
        </div>
        <Button onClick={run} disabled={!canRun} className="h-11 md:h-9">
          {state.status === "done" ? <RotateCcwIcon aria-hidden /> : <PlayIcon aria-hidden />}
          {state.status === "done" ? "Run all probes again" : "Run all probes"}
        </Button>
        <p className="flex items-start gap-2 text-xs text-muted-foreground md:col-span-3">
          <Undo2Icon aria-hidden className="mt-0.5 size-3.5 shrink-0" />
          <span className="min-w-0">
            Each probe runs in its own transaction on a connection logged in as{" "}
            <code className="font-mono">lab_runner</code>, switches to the{" "}
            <code className="font-mono">authenticated</code> role with the persona&apos;s claims, runs one
            fixed statement and is rolled back. Nothing a probe does is kept.
          </span>
        </p>
      </div>

      <div aria-live="polite" aria-busy={state.status === "running"} className="flex flex-col gap-3">
        {state.status === "idle" ? (
          <div className="rounded-xl border border-dashed bg-card px-4 py-5 text-sm">
            <p className="font-medium">No probe has run in this session yet.</p>
            <p className="text-muted-foreground">
              Results appear here only after the probes run against your sandbox.
            </p>
          </div>
        ) : null}
        {state.status === "running" ? (
          <p className="flex items-center gap-2 rounded-xl border bg-card px-4 py-3 text-sm">
            <StatusIcon status="running" /> Running probes as the persona
          </p>
        ) : null}
        {state.status === "error" ? (
          <div
            role="alert"
            className="flex flex-col items-start gap-2 rounded-xl border border-danger/40 bg-card px-4 py-3 text-sm"
          >
            <p className="flex items-center gap-2 font-medium">
              <StatusIcon status="error" /> The probes did not run
            </p>
            <p className="text-muted-foreground">
              {state.message} This is a request error, not a blocked probe.
            </p>
          </div>
        ) : null}
        {state.status === "done" ? <ProbeResults run={state.run} /> : null}
      </div>
    </div>
  );
}

function ProbeResults({ run }: { run: ProbeRun }) {
  const count = (v: ProbeOutcome["verdict"]) => run.results.filter((r) => r.verdict === v).length;
  const leaks = count("leak");
  const blockedLayers = [...new Set(run.results.filter((r) => r.verdict === "blocked").map((r) => r.layer))];
  return (
    <>
      <div className="flex flex-col gap-2 rounded-xl border bg-card px-4 py-3 text-sm" data-testid="probe-summary">
        <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <SourceBadge source="run-now" detail={`at ${formatClock(run.ran_at)} UTC`} />
          As {run.persona.display_name} against {run.target.name}, all rolled back
        </p>
        <p className="tabular">
          {plural(run.results.length, "probe")} ran: {count("blocked")} blocked, {leaks}{" "}
          {leaks === 1 ? "leak" : "leaks"}, {count("inconclusive")} inconclusive.
        </p>
        {blockedLayers.length > 0 ? (
          <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
            Blocked by
            {blockedLayers.map((layer) => (
              <LayerBadge key={layer} layer={layer} />
            ))}
          </p>
        ) : null}
      </div>
      {leaks > 0 ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-xl border-2 border-danger bg-danger/10 px-4 py-3 text-sm"
        >
          <TriangleAlertIcon aria-hidden className="mt-0.5 size-5 shrink-0 text-danger" />
          <p>
            <span className="font-semibold">Isolation failed.</span>{" "}
            {plural(leaks, "probe")} saw or changed rows of another business. The rows are listed below
            and nothing is hidden.
          </p>
        </div>
      ) : null}
      <ol className="flex flex-col gap-3">
        {run.results.map((result) => (
          <ProbeCard key={result.probe} result={result} target={run.target} />
        ))}
      </ol>
    </>
  );
}

function shown(n: number | null | undefined, missing: string): string {
  return n === null || n === undefined ? missing : String(n);
}

function ProbeCard({ result, target }: { result: ProbeOutcome; target: ProbeRun["target"] }) {
  const refused = Boolean(result.error);
  // Zero rows to find is the usual reason a read is inconclusive on a fresh sandbox. The fix
  // is data, not a different verdict: give the target business rows, then run again.
  const needsRows = result.verdict === "inconclusive" && result.kind === "read" && result.existing === 0;
  const facts: { label: string; value: string }[] =
    result.kind === "read"
      ? [
          { label: "Rows that exist (your session)", value: shown(result.existing, "not read") },
          { label: "Rows the persona saw", value: shown(result.persona_rows, refused ? "refused" : "not read") },
          { label: "Persona's own business (control)", value: shown(result.own_rows, "not read") },
        ]
      : [
          { label: "Rows that exist (your session)", value: shown(result.existing, "not read") },
          {
            label: "Rows changed",
            value: refused ? "refused" : shown(result.rows_affected, result.returned !== undefined ? "see returned" : "none reported"),
          },
        ];
  return (
    <li
      data-probe={result.probe}
      data-verdict={result.verdict}
      data-layer={result.layer}
      className={cn(
        "flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-3 md:p-4",
        result.verdict === "leak" && "border-2 border-danger bg-danger/10",
        result.verdict === "inconclusive" && "border-warning/60",
      )}
    >
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
        <VerdictBadge verdict={result.verdict} />
        <h3 className="order-last w-full min-w-0 text-sm font-medium sm:order-none sm:w-auto sm:flex-1">{result.label}</h3>
        <span className="ml-auto flex items-center gap-2 sm:ml-0">
          <span className="rounded-md border px-1.5 text-[0.6875rem] text-muted-foreground uppercase">
            {result.kind}
          </span>
          <LayerBadge layer={result.layer} />
        </span>
      </div>
      <pre className="rounded-md bg-muted px-2 py-1.5 font-mono text-xs whitespace-pre-wrap break-words">
        <code>{result.statement}</code>
      </pre>
      <dl className="grid grid-cols-2 gap-x-3 gap-y-2 text-sm xl:grid-cols-4">
        {facts.map((f) => (
          <div key={f.label} className="flex flex-col gap-0.5">
            <dt className="text-xs text-muted-foreground">{f.label}</dt>
            <dd className="font-medium tabular">{f.value}</dd>
          </div>
        ))}
        <div className="flex min-w-0 flex-col gap-0.5">
          <dt className="text-xs text-muted-foreground">Database error</dt>
          <dd className="min-w-0">
            {result.error ? (
              <span className="flex flex-col gap-0.5">
                <code className="self-start rounded-sm bg-muted px-1 font-mono text-xs" data-testid="probe-code">
                  {result.error.code}
                </code>
                <span className="text-xs break-words text-muted-foreground">{result.error.message}</span>
              </span>
            ) : (
              <span className="text-xs text-muted-foreground">none</span>
            )}
          </dd>
        </div>
      </dl>
      {result.returned !== undefined && result.returned !== null ? (
        <p className="text-xs">
          <span className="text-muted-foreground">Returned </span>
          <code className="font-mono break-all">{JSON.stringify(result.returned)}</code>
        </p>
      ) : null}
      <p className={cn("text-sm", result.verdict !== "leak" && "text-muted-foreground")}>
        {result.verdict === "inconclusive" ? <span className="font-medium text-foreground">Why inconclusive: </span> : null}
        {result.explanation}
        {result.kind === "read" && result.own_rows === 0 && result.verdict !== "leak"
          ? " The persona also saw 0 rows in its own business, so this control does not show its session reading rows."
          : ""}
      </p>
      {needsRows ? (
        <div className="flex flex-col items-start gap-2 rounded-lg border border-dashed px-3 py-2.5 text-sm" data-testid="probe-next-step">
          <p>
            <span className="font-medium">Next step: </span>
            send {target.name} one message from the simulator. A routed message creates a contact, a
            conversation, messages and, with the booking assistant on, a booking request. Then come back and
            run the probes again.
          </p>
          <Link
            href={`/w/${target.slug}/messages`}
            className={cn(buttonVariants({ variant: "outline" }), "h-11 md:h-8")}
          >
            <MessageSquarePlusIcon aria-hidden />
            Open Messages for {target.name}
          </Link>
        </div>
      ) : null}
    </li>
  );
}
