import { Suspense } from "react";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";

import { getTenantSettings } from "@/capabilities/tenancy/server/settings";
import { getWorkspace } from "@/capabilities/tenancy/server/shell";
import { PayloadViewer } from "@/components/product/payload-viewer";
import { SourceBadge } from "@/components/product/source-badge";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Settings" };

export default function SettingsPage({ params }: { params: Promise<{ tenant: string }> }) {
  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <Suspense fallback={<Skeleton className="h-96 rounded-xl" />}>
        <Settings params={params} />
      </Suspense>
    </div>
  );
}

const time = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
  timeZone: "UTC",
});
const formatTime = (iso: string) => `${time.format(new Date(iso))} UTC`;

function Row({ term, children }: { term: string; children: React.ReactNode }) {
  return (
    <>
      <dt className="text-muted-foreground">{term}</dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </>
  );
}

function Code({ children }: { children: React.ReactNode }) {
  return <code className="rounded-sm bg-muted px-1 font-mono text-xs break-all">{children}</code>;
}

const dl = "grid grid-cols-[9rem_minmax(0,1fr)] gap-x-3 gap-y-1.5 rounded-xl border bg-card px-4 py-3 text-sm max-sm:grid-cols-1";

async function Settings({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  const workspace = await getWorkspace(tenant);
  if (!workspace) notFound();
  const settings = await getTenantSettings(workspace.id);
  if (!settings) notFound();
  const t = settings.tenant;

  return (
    <>
      <div className="flex flex-col gap-2">
        <p className="max-w-3xl text-sm text-muted-foreground">
          The configuration of {t.name} exactly as stored, read now as your session. This page is read only.
          Configuration is data in <Code>tenants</Code>, <Code>channels</Code> and{" "}
          <Code>tenant_capabilities</Code>: changing it never needs a deploy, and no application code checks
          which business it is.
        </p>
        <p className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
          <SourceBadge source="run-now" detail={`read ${formatTime(settings.readAt)}`} /> Through RLS, as a member of
          this business.
        </p>
      </div>

      <section aria-labelledby="fingerprint-heading" className="flex flex-col gap-3">
        <h2 id="fingerprint-heading" className="text-sm font-semibold">
          Configuration fingerprint
        </h2>
        {settings.fingerprint ? (
          <div className="flex flex-col gap-2 rounded-xl border bg-card px-4 py-3 text-sm">
            <p className="text-xs text-muted-foreground">
              SHA-256 of the canonical JSON below, from <Code>public.tenant_config_hashes()</Code>.
            </p>
            <code data-testid="config-hash" className="font-mono text-xs break-all">
              {settings.fingerprint.hash}
            </code>
            <p className="text-xs text-muted-foreground">
              It changes only when tenant fields, channels or capability config change. The{" "}
              <Link href={`/w/${t.slug}/lab/reuse`} className="text-primary underline underline-offset-4">
                Capability Reuse Lab
              </Link>{" "}
              compares it before and after adding a business.
            </p>
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">No fingerprint was returned for this business.</p>
        )}
        {settings.fingerprint ? (
          <PayloadViewer label="Fingerprinted configuration" value={settings.fingerprint.config} />
        ) : null}
      </section>

      <section aria-labelledby="tenant-heading" className="flex flex-col gap-3">
        <h2 id="tenant-heading" className="text-sm font-semibold">
          Business
        </h2>
        <dl className={dl}>
          <Row term="Name">{t.name}</Row>
          <Row term="Slug">
            <Code>{t.slug}</Code>
          </Row>
          <Row term="Industry">{t.industry}</Row>
          <Row term="Time zone">
            <Code>{t.timezone}</Code>
          </Row>
          <Row term="Locale">
            <Code>{t.locale}</Code>
          </Row>
          <Row term="Brand">
            <Code>{JSON.stringify(t.brand)}</Code>
          </Row>
          <Row term="Tenant id">
            <Code>{t.id}</Code>
          </Row>
          <Row term="Created">{formatTime(t.created_at)}</Row>
        </dl>
      </section>

      <section aria-labelledby="channel-heading" className="flex flex-col gap-3">
        <h2 id="channel-heading" className="text-sm font-semibold">
          Channel
        </h2>
        {settings.channels.length === 0 ? (
          <p className="text-sm text-muted-foreground">No channel is registered for this business.</p>
        ) : (
          settings.channels.map((channel) => (
            <dl key={channel.phone_number_id} className={dl}>
              <Row term="Provider">{channel.provider} (simulated in this demo)</Row>
              <Row term="phone_number_id">
                <Code>{channel.phone_number_id}</Code>
              </Row>
              <Row term="Display phone">{channel.display_phone}</Row>
              <Row term="Routing">Inbound messages are routed to this business by phone_number_id only.</Row>
            </dl>
          ))
        )}
      </section>

      <section aria-labelledby="capabilities-heading" className="flex flex-col gap-3">
        <h2 id="capabilities-heading" className="text-sm font-semibold">
          Capabilities
        </h2>
        <ul className="flex flex-col gap-3">
          {settings.capabilities.map((capability) => (
            <li
              key={capability.capability_key}
              data-capability={capability.capability_key}
              className="flex flex-col gap-2 rounded-xl border bg-card px-4 py-3"
            >
              <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                <h3 className="text-sm font-medium">{capability.name}</h3>
                <Code>{capability.capability_key}</Code>
                <span className="text-xs text-muted-foreground">
                  {capability.enabled ? "Enabled" : "Disabled"} · config updated {formatTime(capability.updated_at)}
                </span>
              </div>
              {capability.description ? (
                <p className="text-xs text-muted-foreground">{capability.description}</p>
              ) : null}
              {capability.capability_key === "booking" ? (
                <p className="text-xs text-muted-foreground">
                  Templates not set here fall back to the platform defaults in <Code>app.booking_config</Code>.
                </p>
              ) : null}
              <p className="text-label font-medium">Config as stored</p>
              <pre
                aria-label={`${capability.capability_key} config`}
                className="rounded-lg bg-muted/50 p-3 font-mono text-xs leading-relaxed break-all whitespace-pre-wrap"
              >
                <code>{JSON.stringify(capability.config, null, 2)}</code>
              </pre>
            </li>
          ))}
        </ul>
        {settings.notEnabled.length > 0 ? (
          <p className="text-sm text-muted-foreground">
            Not enabled for this business: {settings.notEnabled.map((c) => c.name).join(", ")}.
          </p>
        ) : null}
      </section>
    </>
  );
}
