import { Suspense, type ReactNode } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { UsersIcon } from "lucide-react";

import { loadCoverage, loadLabScope } from "@/capabilities/lab/server/isolation";
import { BrowserProbe } from "@/capabilities/lab/ui/browser-probe";
import { CoverageTable } from "@/capabilities/lab/ui/coverage-table";
import { IsolationWhy } from "@/capabilities/lab/ui/isolation-why";
import { LiveProbes } from "@/capabilities/lab/ui/live-probes";
import { getWorkspace } from "@/capabilities/tenancy/server/shell";
import { EmptyState } from "@/components/product/empty-state";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Isolation Lab" };

type Params = Promise<{ tenant: string }>;

export default function IsolationLabPage({ params }: { params: Params }) {
  return (
    <div className="flex flex-col gap-4">
      <p className="max-w-3xl text-sm text-muted-foreground">
        A staff persona of one business tries to read and change another business in your sandbox. Each
        result names the layer that answered and the database error code. Results appear only after a run.
        Businesses, personas and rows are synthetic.
      </p>
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="flex min-w-0 flex-col gap-8">
          <Section id="live" title="Live probes as a persona">
            <Suspense fallback={<Skeleton className="h-40 rounded-xl" />}>
              <Probes params={params} />
            </Suspense>
          </Section>
          <Section id="coverage" title="Row level security coverage">
            <Suspense fallback={<Skeleton className="h-64 rounded-xl" />}>
              <Coverage />
            </Suspense>
          </Section>
        </div>
        <aside aria-labelledby="why-heading" className="flex min-w-0 flex-col gap-3">
          <h2 id="why-heading" className="text-sm font-semibold">
            Why it matters
          </h2>
          <IsolationWhy />
        </aside>
      </div>
    </div>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section aria-labelledby={`${id}-heading`} className="flex min-w-0 flex-col gap-3">
      <h2 id={`${id}-heading`} className="text-sm font-semibold">
        {title}
      </h2>
      {children}
    </section>
  );
}

async function Probes({ params }: { params: Params }) {
  const { tenant } = await params;
  const workspace = await getWorkspace(tenant);
  if (!workspace) notFound();
  const result = await loadLabScope();
  if (result.kind === "error") {
    return (
      <p role="alert" className="rounded-xl border border-danger/40 bg-card px-4 py-3 text-sm">
        {result.message} No probe ran.
      </p>
    );
  }
  const { scope } = result;
  if (scope.personas.length === 0 || scope.tenants.length < 2) {
    return (
      <EmptyState
        icon={UsersIcon}
        title="Not enough businesses to probe"
        description="Probes need a staff persona and at least two businesses in your sandbox."
      />
    );
  }
  const persona = scope.personas.find((p) => p.tenant_id === workspace.id) ?? scope.personas[0];
  return (
    <div className="flex flex-col gap-8">
      <LiveProbes personas={scope.personas} tenants={scope.tenants} defaultPersonaId={persona.principal_id} />
      <Section id="browser" title="Browser probe with your own session">
        <BrowserProbe sandboxId={scope.sandbox_id} workspaceId={workspace.id} />
      </Section>
    </div>
  );
}

async function Coverage() {
  const result = await loadCoverage();
  if (result.kind === "error") {
    return (
      <p role="alert" className="rounded-xl border border-danger/40 bg-card px-4 py-3 text-sm">
        {result.message} No coverage result is shown.
      </p>
    );
  }
  return <CoverageTable rows={result.rows} readAt={result.readAt} />;
}
