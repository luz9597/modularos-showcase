import type { ReactNode } from "react";

import { SourceBadge } from "@/components/product/source-badge";

import { CAPABILITIES, INVARIANTS, LIFECYCLES, type CapabilityInfo } from "../architecture";

const SECTIONS = [
  { id: "capabilities", label: "Capabilities" },
  { id: "lifecycles", label: "Request lifecycles" },
  { id: "invariants", label: "Invariants" },
] as const;

export function ArchitectureExplorer() {
  return (
    <div className="flex flex-col gap-8">
      <nav aria-label="On this page" className="border-b">
        <ul className="-mb-px flex flex-wrap gap-1">
          {SECTIONS.map((s) => (
            <li key={s.id}>
              <a
                href={`#${s.id}`}
                className="inline-flex min-h-11 items-center border-b-2 border-transparent px-3 text-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring md:min-h-9"
              >
                {s.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>

      <Section id="capabilities" title="Capabilities and what they own">
        <p className="max-w-3xl text-sm text-muted-foreground">
          A capability reads another capability&apos;s tables only through its SQL functions or views. Table and
          function names are the ones in the migrations.
        </p>
        <ul className="grid grid-cols-1 gap-3 md:grid-cols-2 2xl:grid-cols-3">
          {CAPABILITIES.map((c) => (
            <CapabilityCard key={c.key} capability={c} />
          ))}
        </ul>
      </Section>

      <Section id="lifecycles" title="Request lifecycles">
        <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
          {LIFECYCLES.map((l) => (
            <article
              key={l.key}
              aria-labelledby={`lifecycle-${l.key}`}
              className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4"
            >
              <div className="flex flex-col gap-0.5">
                <h3 id={`lifecycle-${l.key}`} className="text-sm font-semibold">
                  {l.title}
                </h3>
                <code className="font-mono text-[0.6875rem] break-all text-muted-foreground">{l.entry}</code>
              </div>
              <ol className="flex flex-col gap-2">
                {l.steps.map((step, i) => (
                  <li key={i} className="grid grid-cols-[1.5rem_minmax(0,1fr)] gap-x-2 text-sm">
                    <span className="text-muted-foreground tabular">{i + 1}.</span>
                    <span className="flex flex-col gap-0.5">
                      <span className="self-start rounded-md border px-1 text-[0.6875rem] text-muted-foreground">
                        {step.where}
                      </span>
                      <span>{step.text}</span>
                    </span>
                  </li>
                ))}
              </ol>
            </article>
          ))}
        </div>
      </Section>

      <Section id="invariants" title="Where each invariant is enforced">
        <ul className="flex flex-col divide-y rounded-xl border bg-card">
          {INVARIANTS.map((inv) => (
            <li
              key={inv.id}
              data-invariant={inv.id}
              className="grid grid-cols-1 gap-2 px-4 py-3 text-sm md:grid-cols-[3rem_minmax(0,1.2fr)_minmax(0,1fr)_minmax(0,1fr)] md:gap-4"
            >
              <span className="font-mono text-xs font-semibold">{inv.id}</span>
              <span>{inv.statement}</span>
              <span className="flex flex-col gap-0.5">
                <span className="text-xs text-muted-foreground">Enforced by</span>
                {inv.enforcedBy.map((e) => (
                  <span key={e}>{e}</span>
                ))}
              </span>
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="text-xs text-muted-foreground">Tested in</span>
                {inv.tests.map((t) => (
                  <code key={t} className="font-mono text-xs break-all">
                    {t}
                  </code>
                ))}
              </span>
            </li>
          ))}
        </ul>
        <p className="text-xs text-muted-foreground">
          The guarantees hold for every application role. The table owner can still alter tables, which is a
          stated limit in the security model.
        </p>
      </Section>
    </div>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-heading`} className="flex min-w-0 scroll-mt-20 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id={`${id}-heading`} className="text-sm font-semibold">
          {title}
        </h2>
        <SourceBadge source="explanation" />
      </div>
      {children}
    </section>
  );
}

function List({ label, items, empty }: { label: string; items: ReactNode[]; empty: string }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      {items.length === 0 ? (
        <p className="text-xs text-muted-foreground">{empty}</p>
      ) : (
        <ul className="flex flex-wrap gap-1">{items}</ul>
      )}
    </div>
  );
}

function Chip({ children }: { children: ReactNode }) {
  return (
    <li className="max-w-full rounded-md border bg-background px-1.5 py-0.5 font-mono text-xs break-all">{children}</li>
  );
}

function CapabilityCard({ capability: c }: { capability: CapabilityInfo }) {
  return (
    <li data-capability={c.key} className="flex min-w-0 flex-col gap-3 rounded-xl border bg-card p-4">
      <div className="flex flex-col gap-0.5">
        <h3 className="text-sm font-semibold">{c.name}</h3>
        <p className="text-sm text-muted-foreground">{c.summary}</p>
      </div>
      <List
        label={`Tables (${c.tables.length})`}
        empty="None, reads only"
        items={c.tables.map((t) => (
          <Chip key={t}>{t}</Chip>
        ))}
      />
      <div className="flex flex-col gap-1">
        <p className="text-xs font-medium text-muted-foreground">SQL functions ({c.sqlFunctions.length})</p>
        <ul className="flex flex-col gap-1">
          {c.sqlFunctions.map((f) => (
            <li key={f.name} className="text-xs">
              <code className="font-mono break-all">{f.name}</code>{" "}
              <span className="text-muted-foreground">{f.note}</span>
            </li>
          ))}
        </ul>
      </div>
      <List
        label="Edge Functions"
        empty="None"
        items={c.edgeFunctions.map((f) => (
          <Chip key={f}>{f}</Chip>
        ))}
      />
      <List
        label="UI routes"
        empty="None"
        items={c.routes.map((r) => (
          <Chip key={r}>{r}</Chip>
        ))}
      />
    </li>
  );
}
