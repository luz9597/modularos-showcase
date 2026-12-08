"use client";

import { useState, useTransition } from "react";
import { GlobeLockIcon, PlayIcon, RotateCcwIcon } from "lucide-react";

import { SourceBadge } from "@/components/product/source-badge";
import { StatusIcon } from "@/components/product/status";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/browser";

import { formatClock, plural } from "../format";

interface BrowserResult {
  ranAt: string;
  tenants: { slug: string; name: string; sandbox_id: string }[];
  sandboxIds: string[];
  randomId: string;
  randomCount: number;
  controlCount: number | null;
}

type State =
  | { status: "idle" }
  | { status: "running" }
  | { status: "done"; result: BrowserResult }
  | { status: "error"; message: string };

/**
 * Runs from this browser with the visitor's own session and the publishable key, so RLS
 * answers the real session. Nothing here is passed through the server or an Edge Function.
 */
export function BrowserProbe({ sandboxId, workspaceId }: { sandboxId: string; workspaceId: string }) {
  const [state, setState] = useState<State>({ status: "idle" });
  const [busy, startTransition] = useTransition();

  function run() {
    setState({ status: "running" });
    startTransition(async () => {
      const supabase = createClient();
      const randomId = crypto.randomUUID();
      const [tenants, random, control] = await Promise.all([
        supabase.from("tenants").select("slug, name, sandbox_id").order("created_at").order("slug"),
        supabase.from("contacts").select("id", { count: "exact", head: true }).eq("tenant_id", randomId),
        supabase.from("contacts").select("id", { count: "exact", head: true }).eq("tenant_id", workspaceId),
      ]);
      if (tenants.error || random.error || random.count === null) {
        setState({
          status: "error",
          message: `The database answered ${tenants.error?.code ?? random.error?.code ?? "without a count"}.`,
        });
        return;
      }
      const rows = (tenants.data ?? []) as BrowserResult["tenants"];
      setState({
        status: "done",
        result: {
          ranAt: new Date().toISOString(),
          tenants: rows,
          sandboxIds: [...new Set(rows.map((r) => r.sandbox_id))],
          randomId,
          randomCount: random.count,
          controlCount: control.error ? null : control.count,
        },
      });
    });
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-3 rounded-xl border bg-card p-4 text-sm sm:flex-row sm:items-center">
        <GlobeLockIcon aria-hidden className="hidden size-5 shrink-0 text-muted-foreground sm:block" />
        <p className="min-w-0 flex-1 text-muted-foreground">
          <span className="font-medium text-foreground">Your browser session, publishable key, RLS.</span> These
          two queries go straight from this tab to the database API with your own sign-in. You do not know
          another visitor&apos;s ids, so the probe asks for every business with no filter, then for contacts
          of an id you could only guess.
        </p>
        <Button variant="outline" onClick={run} disabled={busy} className="h-11 shrink-0 md:h-9">
          {state.status === "done" ? <RotateCcwIcon aria-hidden /> : <PlayIcon aria-hidden />}
          {state.status === "done" ? "Run again" : "Run browser probe"}
        </Button>
      </div>

      <div aria-live="polite" aria-busy={state.status === "running"}>
        {state.status === "idle" ? (
          <p className="rounded-xl border border-dashed bg-card px-4 py-3 text-sm text-muted-foreground">
            Not run yet in this session.
          </p>
        ) : null}
        {state.status === "running" ? (
          <p className="flex items-center gap-2 rounded-xl border bg-card px-4 py-3 text-sm">
            <StatusIcon status="running" /> Querying as your session
          </p>
        ) : null}
        {state.status === "error" ? (
          <p role="alert" className="rounded-xl border border-danger/40 bg-card px-4 py-3 text-sm">
            The browser probe failed: {state.message} This is a request error, not a result.
          </p>
        ) : null}
        {state.status === "done" ? (
          <BrowserResultView result={state.result} sandboxId={sandboxId} />
        ) : null}
      </div>
    </div>
  );
}

function BrowserResultView({ result, sandboxId }: { result: BrowserResult; sandboxId: string }) {
  const onlyOwn = result.sandboxIds.length === 1 && result.sandboxIds[0] === sandboxId;
  return (
    <div className="flex flex-col gap-3 rounded-xl border bg-card p-4 text-sm" data-testid="browser-probe-result">
      <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
        <SourceBadge source="run-now" detail={`at ${formatClock(result.ranAt)} UTC`} />
        From this browser, as your session
      </p>
      <div className="flex flex-col gap-1.5">
        <p className="font-medium">
          1. <code className="font-mono text-xs">select slug, name, sandbox_id from tenants</code> with no filter
        </p>
        <p data-testid="browser-tenants">
          {plural(result.tenants.length, "business", "businesses")} came back from{" "}
          {plural(result.sandboxIds.length, "sandbox", "sandboxes")}
          {onlyOwn ? ", and that sandbox is yours." : ". Not all of them are in your sandbox."}
        </p>
        <ul className="flex flex-wrap gap-1.5">
          {result.tenants.map((t) => (
            <li key={t.slug} className="rounded-md border bg-background px-1.5 py-0.5 text-xs">
              {t.name}
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">
          Every other visitor has their own copy of these businesses in their own sandbox. The policy on{" "}
          <code className="font-mono">tenants</code> returns only businesses you are a member of, so theirs do
          not appear.
        </p>
      </div>
      <div className="flex flex-col gap-1.5">
        <p className="font-medium">
          2. <code className="font-mono text-xs">select count(*) from contacts where tenant_id = $1</code>
        </p>
        <p data-testid="browser-random">
          With an id generated in this browser (<code className="font-mono text-xs break-all">{result.randomId}</code>):{" "}
          <span className="font-medium tabular">{result.randomCount}</span> rows.
          {result.controlCount !== null ? (
            <>
              {" "}
              Control with your current business&apos;s id:{" "}
              <span className="font-medium tabular">{result.controlCount}</span> rows.
            </>
          ) : null}
        </p>
        <p className="text-xs text-muted-foreground">
          A guessed id gets nothing back. This alone does not prove that a real business of someone else is
          hidden, because nobody can name one from here; the live probes above do that against rows that
          really exist.
        </p>
      </div>
    </div>
  );
}
