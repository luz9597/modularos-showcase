"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { ArrowRightIcon, PlusIcon, RefreshCwIcon, SendIcon, SparklesIcon } from "lucide-react";

import { bookingStages } from "@/capabilities/booking/ui/turn-stages";
import {
  DemoInboundError,
  sendSimulatedMessage,
  type MessageResult,
} from "@/capabilities/messaging/demo-inbound";
import { routingStages } from "@/capabilities/messaging/ui/routing-stages";
import { CheckList } from "@/components/product/check-list";
import { PayloadViewer } from "@/components/product/payload-viewer";
import { SourceBadge } from "@/components/product/source-badge";
import { StatusIcon } from "@/components/product/status";
import { TraceTimeline } from "@/components/product/trace-timeline";
import { Button } from "@/components/ui/button";
import { createClient } from "@/lib/supabase/browser";

import { compareReads, diffDefinitions } from "../compare";
import { emptyForm, exampleForm, toDefinition, withName, type DefinitionForm } from "../definition";
import {
  businessDefinition,
  type Capability,
  type FingerprintRead,
  type OnboardResult,
} from "../schema";
import { onboardBusiness, rereadFingerprints } from "../server/actions";
import { DefinitionFields } from "./definition-form";
import { ComparisonList, FingerprintList, readTime } from "./fingerprints";
import { REUSE_INFO } from "./info";

type Added = Extract<OnboardResult, { ok: true }>;
type Failure = { message: string; code?: string };

interface Routing {
  phoneNumberId: string;
  from: string;
  sentAt: string;
  result: MessageResult;
}

function randomCustomer() {
  const digits = Array.from(crypto.getRandomValues(new Uint8Array(7)), (n) => n % 10).join("");
  return `55119${digits}`;
}

function StepHeading({ n, id, children }: { n: number; id: string; children: React.ReactNode }) {
  return (
    <h2 id={id} className="flex items-baseline gap-2 text-sm font-semibold">
      <span className="text-muted-foreground tabular">{n}.</span>
      {children}
    </h2>
  );
}

/** Always-visible JSON. The scroll box is focusable so keyboard users can scroll it. */
function JsonBlock({ id, label, value }: { id: string; label: string; value: unknown }) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <p className="text-label font-medium" id={`${id}-label`}>
        {label}
      </p>
      <pre
        tabIndex={0}
        role="region"
        aria-labelledby={`${id}-label`}
        data-testid={id}
        className="max-h-[32rem] overflow-auto rounded-xl border bg-muted/50 p-3 font-mono text-xs leading-relaxed outline-none focus-visible:ring-2 focus-visible:ring-ring"
      >
        <code>{JSON.stringify(value, null, 2)}</code>
      </pre>
    </div>
  );
}

function ErrorBox({ title, failure }: { title: string; failure: Failure }) {
  return (
    <div role="alert" className="flex flex-col gap-1 rounded-xl border border-danger/40 bg-card px-4 py-3 text-sm">
      <p className="flex items-center gap-2 font-medium">
        <StatusIcon status="error" /> {title}
        {failure.code ? <code className="rounded-sm bg-muted px-1 font-mono text-xs">{failure.code}</code> : null}
      </p>
      <p className="text-muted-foreground" data-testid="error-message">
        {failure.message}
      </p>
    </div>
  );
}

export function ReuseLab({
  initialRead,
  catalog,
  timezones,
  defaultTimezone,
}: {
  initialRead: FingerprintRead;
  catalog: Capability[];
  timezones: string[];
  /** Time zone of the workspace the visitor came from. */
  defaultTimezone: string;
}) {
  const catalogKeys = useMemo(() => catalog.map((c) => c.key), [catalog]);
  // Held in state: a later server render must not move the baseline under the comparison.
  const [before, setBefore] = useState<FingerprintRead>(initialRead);
  const [form, setForm] = useState<DefinitionForm>(() => emptyForm(initialRead.rows, defaultTimezone));
  const [example, setExample] = useState(false);
  const [showIssues, setShowIssues] = useState(false);
  const [added, setAdded] = useState<Added | null>(null);
  const [addError, setAddError] = useState<Failure | null>(null);
  const [after, setAfter] = useState<FingerprintRead | null>(null);
  const [afterError, setAfterError] = useState<Failure | null>(null);
  const [routing, setRouting] = useState<Routing | null>(null);
  const [routingError, setRoutingError] = useState<Failure | null>(null);
  const [pending, startTransition] = useTransition();

  const definition = useMemo(() => toDefinition(form, catalogKeys), [form, catalogKeys]);
  const parsed = businessDefinition.safeParse(definition);
  const issues = showIssues && !parsed.success ? parsed.error.issues : null;
  const takenSlugs = before.rows.map((row) => row.slug);

  const update = (patch: Partial<DefinitionForm>) => {
    setExample(false);
    setForm((f) => ({ ...f, ...patch }));
  };

  function readBefore() {
    startTransition(async () => {
      const read = await rereadFingerprints();
      if (read.ok) setBefore({ readAt: read.readAt, rows: read.rows });
    });
  }

  function readAfter() {
    startTransition(async () => {
      const read = await rereadFingerprints();
      if (read.ok) {
        setAfter({ readAt: read.readAt, rows: read.rows });
        setAfterError(null);
      } else {
        setAfterError(read);
      }
    });
  }

  function add(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setShowIssues(true);
    setAddError(null);
    if (!parsed.success) return;
    startTransition(async () => {
      const result = await onboardBusiness(definition);
      if (!result.ok) {
        setAddError(result);
        return;
      }
      setAdded(result);
      // A separate read after the write: the comparison uses two real reads.
      const read = await rereadFingerprints();
      if (read.ok) setAfter({ readAt: read.readAt, rows: read.rows });
      else setAfterError(read);
    });
  }

  function sendMessage(phoneNumberId: string) {
    setRoutingError(null);
    startTransition(async () => {
      const from = randomCustomer();
      try {
        const result = await sendSimulatedMessage(createClient(), {
          kind: "message",
          phone_number_id: phoneNumberId,
          from,
          text: "Hello, I would like to book a time",
          wamid: `wamid.reuse.${crypto.randomUUID()}`,
          profile_name: "Simulator customer",
        });
        setRouting({ phoneNumberId, from, sentAt: new Date().toISOString(), result });
      } catch (e) {
        setRoutingError({
          message: e instanceof DemoInboundError ? e.message : "The request failed. Try again.",
          code: e instanceof DemoInboundError ? (e.code ?? undefined) : undefined,
        });
      }
    });
  }

  function startOver() {
    // The latest read becomes the new baseline for the next business.
    const baseline = after ?? before;
    setBefore(baseline);
    setForm(emptyForm(baseline.rows, defaultTimezone));
    setExample(false);
    setShowIssues(false);
    setAdded(null);
    setAddError(null);
    setAfter(null);
    setAfterError(null);
    setRouting(null);
    setRoutingError(null);
  }

  const comparison = after ? compareReads(before.rows, after.rows) : null;
  const unchanged = comparison?.existing.filter((row) => row.result === "unchanged").length ?? 0;
  const changes = added ? diffDefinitions(added.sent, added.stored) : [];
  const storedPhone = typeof added?.stored.phone_number_id === "string" ? added.stored.phone_number_id : added?.sent.phone_number_id;
  const landedRow = routing?.result.tenant_id
    ? (after?.rows.find((row) => row.tenantId === routing.result.tenant_id) ??
      before.rows.find((row) => row.tenantId === routing.result.tenant_id))
    : undefined;
  const landedInNew = Boolean(added && routing?.result.tenant_id === added.tenantId);

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
      <div className="flex min-w-0 flex-col gap-8">
        {/* 1. Before */}
        <section aria-labelledby="step-before" className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <StepHeading n={1} id="step-before">
              Before: your businesses and their configuration fingerprints
            </StepHeading>
            {added ? null : (
              <Button variant="outline" onClick={readBefore} disabled={pending} className="ml-auto h-11 md:h-8">
                <RefreshCwIcon aria-hidden /> Read again
              </Button>
            )}
          </div>
          <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            <SourceBadge source="run-now" detail={`read ${readTime(before.readAt)}`} />
            public.tenant_config_hashes() as your session. {before.rows.length} businesses visible through RLS.
          </p>
          <FingerprintList rows={before.rows} label="Businesses before" />
          <PayloadViewer
            label="Raw read (what each hash is computed over)"
            value={before.rows.map((row) => ({ slug: row.slug, config_hash: row.hash, config: row.config }))}
          />
        </section>

        {/* 2. Define + 3. Add */}
        <section aria-labelledby="step-define" className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <StepHeading n={2} id="step-define">
              Define a new business
            </StepHeading>
            {added ? null : (
              <Button
                variant="outline"
                disabled={pending}
                className="ml-auto h-11 md:h-8"
                onClick={() => {
                  setForm(exampleForm(before.rows, timezones, defaultTimezone, catalogKeys));
                  setExample(true);
                }}
              >
                <SparklesIcon aria-hidden /> Fill example
              </Button>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            A business is data: tenant fields, one number and the capabilities it uses with their config.
            {example ? " The example is a synthetic business, not one of the seeded ones." : ""}
          </p>
          <form
            onSubmit={add}
            noValidate
            aria-labelledby="step-define"
            className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)]"
          >
            <div className="flex min-w-0 flex-col gap-4 rounded-xl border bg-card p-4">
              <DefinitionFields
                form={form}
                onChange={update}
                onName={(name) => {
                  setExample(false);
                  setForm((f) => withName(f, name, takenSlugs));
                }}
                catalog={catalog}
                timezones={timezones}
                issues={issues}
                disabled={pending || added !== null}
              />
              {added ? null : (
                <div className="flex flex-col gap-2">
                  <StepHeading n={3} id="step-add">
                    Add it
                  </StepHeading>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button type="submit" disabled={pending} className="h-11 md:h-9">
                      <PlusIcon aria-hidden />
                      {pending ? "Adding" : "Add business"}
                    </Button>
                    <span className="text-xs text-muted-foreground">
                      Calls public.onboard_tenant with this JSON. Your sandbox comes from your session.
                    </span>
                  </div>
                  {issues ? (
                    <p role="alert" className="text-sm text-danger">
                      Check the highlighted fields ({issues.length} {issues.length === 1 ? "problem" : "problems"}).
                    </p>
                  ) : null}
                  {addError ? <ErrorBox title="The database refused the business" failure={addError} /> : null}
                </div>
              )}
            </div>
            <div className="flex min-w-0 flex-col gap-2 lg:sticky lg:top-16 lg:self-start">
              <JsonBlock id="definition-json" label="Definition JSON (sent as is)" value={definition} />
            </div>
          </form>
        </section>

        {added ? (
          <section aria-labelledby="step-stored" className="flex flex-col gap-3">
            <StepHeading n={3} id="step-stored">
              Added: the definition as the database stored it
            </StepHeading>
            <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <SourceBadge source="run-now" detail={`ran ${readTime(added.ranAt)}`} />
              public.onboard_tenant returned tenant <code className="font-mono">{added.tenantId}</code>
            </p>
            <div className="rounded-xl border bg-card p-4 text-sm" data-testid="stored-differences">
              {changes.length === 0 ? (
                <p>The stored definition is identical to what was sent.</p>
              ) : (
                <>
                  <p>
                    The stored definition differs from what was sent in {changes.length}{" "}
                    {changes.length === 1 ? "place" : "places"}. app.clean_business_definition keeps whitelisted
                    fields, fills defaults and normalises values:
                  </p>
                  <ul className="mt-2 flex flex-col gap-1">
                    {changes.map((change) => (
                      <li key={change.path} className="text-xs break-words">
                        <span className="font-medium">
                          {change.kind === "dropped" ? "Dropped" : change.kind === "added" ? "Added by the server" : "Changed"}
                        </span>{" "}
                        <code className="font-mono">{change.path}</code>
                        {change.kind === "dropped" ? (
                          <span className="text-muted-foreground"> (sent {change.sent})</span>
                        ) : change.kind === "added" ? (
                          <span className="text-muted-foreground"> = {change.stored}</span>
                        ) : (
                          <span className="text-muted-foreground">
                            {" "}
                            {change.sent} to {change.stored}
                          </span>
                        )}
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
            <JsonBlock id="stored-definition" label="Stored definition (returned by public.onboard_tenant)" value={added.stored} />
          </section>
        ) : null}

        {/* 4. After */}
        {added ? (
          <section aria-labelledby="step-after" className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <StepHeading n={4} id="step-after">
                After: read the fingerprints again and compare
              </StepHeading>
              <Button variant="outline" onClick={readAfter} disabled={pending} className="ml-auto h-11 md:h-8">
                <RefreshCwIcon aria-hidden /> Read again
              </Button>
            </div>
            {afterError ? <ErrorBox title="The read failed" failure={afterError} /> : null}
            {after && comparison ? (
              <>
                <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <SourceBadge source="run-now" detail={`read ${readTime(after.readAt)}`} />
                  Compared with the read at {readTime(before.readAt)}, as full SHA-256 strings.
                </p>
                <p className="text-sm" data-testid="comparison-summary">
                  {unchanged} of {comparison.existing.length} existing businesses have the same fingerprint as before.{" "}
                  {comparison.added.length} new {comparison.added.length === 1 ? "business" : "businesses"} in the new read.
                </p>
                <ComparisonList comparison={comparison} />
              </>
            ) : afterError ? null : (
              <p className="text-sm text-muted-foreground">Reading…</p>
            )}
          </section>
        ) : null}

        {/* 5. Routing */}
        {added && storedPhone ? (
          <section aria-labelledby="step-routing" className="flex flex-col gap-3">
            <StepHeading n={5} id="step-routing">
              Prove routing: message the new number
            </StepHeading>
            <div className="flex flex-wrap items-center gap-2">
              <Button onClick={() => sendMessage(storedPhone)} disabled={pending} className="h-11 md:h-9">
                <SendIcon aria-hidden />
                {routing ? "Send another" : "Send a simulated message"}
              </Button>
              <span className="text-xs text-muted-foreground">
                To phone_number_id <code className="font-mono">{storedPhone}</code> through demo-inbound, the same
                parser and routing as the real webhook. Synthetic message.
              </span>
            </div>
            {routingError ? <ErrorBox title="The send failed" failure={routingError} /> : null}
            {routing ? (
              <div className="flex flex-col gap-3" aria-live="polite">
                <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <SourceBadge source="run-now" detail={`sent ${readTime(routing.sentAt)}`} />
                  From synthetic customer <code className="font-mono">+{routing.from}</code>
                </p>
                <CheckList
                  items={[
                    {
                      name: landedInNew
                        ? `Landed in ${landedRow?.name ?? added.slug}, the business just added`
                        : routing.result.tenant_id
                          ? `Landed in ${landedRow?.name ?? routing.result.tenant_id}, not the business just added`
                          : "Not routed to any business",
                      result: landedInNew ? "pass" : "error",
                      layer: "SQL function",
                      detail: `Decision ${routing.result.decision}. Tenant ${routing.result.tenant_id ?? "none"} resolved from phone_number_id only.`,
                    },
                  ]}
                />
                {landedInNew ? (
                  <p data-testid="landed-in" className="text-sm">
                    Routed to <span className="font-medium">{landedRow?.name ?? added.slug}</span>.{" "}
                    <Link
                      href={`/w/${added.slug}`}
                      className="inline-flex min-h-11 items-center gap-1 text-primary underline underline-offset-4 md:min-h-0"
                    >
                      Open the new workspace <ArrowRightIcon aria-hidden className="size-4" />
                    </Link>
                  </p>
                ) : null}
                <TraceTimeline
                  label="Routing trace"
                  stages={[
                    ...routingStages(routing.result, landedRow?.name, "reuse"),
                    ...(routing.result.booking
                      ? bookingStages(routing.result.booking, {
                          customerText: "Hello, I would like to book a time",
                          idPrefix: "reuse-turn",
                        })
                      : []),
                  ]}
                />
              </div>
            ) : null}
          </section>
        ) : null}

        {added ? (
          <div>
            <Button variant="outline" onClick={startOver} disabled={pending} className="h-11 md:h-9">
              <PlusIcon aria-hidden /> Add another business
            </Button>
          </div>
        ) : null}
      </div>

      <aside aria-labelledby="why-heading" className="flex min-w-0 flex-col gap-3">
        <h2 id="why-heading" className="flex items-center gap-2 text-sm font-semibold">
          Why it matters <SourceBadge source="explanation" />
        </h2>
        <div className="flex flex-col gap-3 rounded-xl border bg-card p-4 text-sm">
          <p>{REUSE_INFO.why}</p>
          <div>
            <p className="text-xs font-medium text-muted-foreground">Invariant</p>
            <p>{REUSE_INFO.invariant}</p>
          </div>
          <div className="flex flex-col gap-2">
            <p className="text-xs font-medium text-muted-foreground">Enforced in</p>
            <ul className="flex flex-col gap-2.5">
              {REUSE_INFO.enforcedBy.map((e) => (
                <li key={e.name} className="flex flex-col gap-0.5">
                  <span className="flex flex-wrap items-center gap-1.5">
                    <code className="font-mono text-xs font-medium break-all">{e.name}</code>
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
