import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { CircleCheckIcon, CircleDotIcon, ImagesIcon, TimerOffIcon, type LucideIcon } from "lucide-react";

import {
  DOWNLOAD_STAGES,
  getGalleryOverview,
  type GalleryOverviewRow,
  type GalleryState,
} from "@/capabilities/gallery/server/overview";
import { IssueLinkButton } from "@/capabilities/gallery/ui/issue-link-button";
import { RemindersPanel } from "@/capabilities/gallery/ui/reminders-panel";
import { getWorkspace } from "@/capabilities/tenancy/server/shell";
import { EmptyState } from "@/components/product/empty-state";
import { StatTile } from "@/components/product/stat-tile";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Gallery" };

const SOURCE = "from your sandbox";

export default function GalleryAdminPage({ params }: { params: Promise<{ tenant: string }> }) {
  return (
    <div className="flex max-w-6xl flex-col gap-6">
      <Suspense fallback={<GallerySkeleton />}>
        <GalleryAdmin params={params} />
      </Suspense>
    </div>
  );
}

const dateTime = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
});
const utc = (iso: string) => `${dateTime.format(new Date(iso))} UTC`;

const STATE: Record<GalleryState, { label: string; icon: LucideIcon; tone: string }> = {
  open: { label: "Open", icon: CircleDotIcon, tone: "text-primary" },
  confirmed: { label: "Confirmed", icon: CircleCheckIcon, tone: "text-success" },
  expired: { label: "Expired", icon: TimerOffIcon, tone: "text-muted-foreground" },
};

async function GalleryAdmin({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  const workspace = await getWorkspace(tenant);
  if (!workspace) notFound();

  if (!workspace.capabilities.includes("gallery")) {
    return (
      <EmptyState
        icon={ImagesIcon}
        title="Client galleries are not enabled for this business"
        description="Switch to a business with the gallery capability to see its galleries."
      />
    );
  }

  const overview = await getGalleryOverview(workspace.id);
  const count = (state: GalleryState) => overview.rows.filter((r) => r.state === state).length;

  return (
    <>
      <p className="max-w-3xl text-sm text-muted-foreground">
        Client galleries for {workspace.name}. Synthetic data: demo clients and demo photographs.
        Clients open a gallery with a private link, no account. Times in UTC; status computed at{" "}
        {utc(overview.now)}.
      </p>

      <section aria-labelledby="gallery-stats" className="flex flex-col gap-3">
        <h2 id="gallery-stats" className="sr-only">
          Gallery counts
        </h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <StatTile label="Galleries" value={overview.rows.length} source={SOURCE} />
          <StatTile label="Open" value={count("open")} source={SOURCE} />
          <StatTile label="Confirmed" value={count("confirmed")} source={SOURCE} />
          <StatTile label="Expired" value={count("expired")} source={SOURCE} />
        </div>
      </section>

      <section aria-labelledby="reminders-heading" className="flex flex-col gap-3">
        <h2 id="reminders-heading" className="text-sm font-semibold">
          Expiry reminders
        </h2>
        <RemindersPanel tenantId={workspace.id} windowHours={overview.reminderHours} />
      </section>

      <section aria-labelledby="galleries-heading" className="flex flex-col gap-3">
        <h2 id="galleries-heading" className="text-sm font-semibold">
          Galleries
        </h2>
        {overview.rows.length === 0 ? (
          <EmptyState
            icon={ImagesIcon}
            title="No galleries yet"
            description="Galleries created for this business appear here."
          />
        ) : (
          <ul className="flex flex-col gap-3">
            {overview.rows.map((row) => (
              <GalleryCard key={row.id} row={row} />
            ))}
          </ul>
        )}
        <p className="text-xs text-muted-foreground">
          Download stages record what the server can know: <code className="font-mono">initiated</code>{" "}
          (ZIP request received), <code className="font-mono">url_issued</code> (a signed photo link was
          handed out) and <code className="font-mono">server_completed</code> (the last ZIP byte left the
          server). Whether a file reached the client&rsquo;s device is never recorded.
        </p>
      </section>
    </>
  );
}

function Field({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("flex min-w-0 flex-col gap-0.5", className)}>
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="min-w-0 text-sm">{children}</dd>
    </div>
  );
}

function GalleryCard({ row }: { row: GalleryOverviewRow }) {
  const state = STATE[row.state];
  const StateIcon = state.icon;
  const clientName = row.client?.name ?? (row.client ? `+${row.client.waId}` : "Unknown client");

  return (
    <li
      data-testid="gallery-row"
      data-state={row.state}
      aria-labelledby={`gallery-${row.id}`}
      className="flex flex-col gap-4 rounded-xl border bg-card p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div className="min-w-0">
          <h3 id={`gallery-${row.id}`} className="text-sm font-semibold">
            {row.title}
          </h3>
          <p className="text-xs text-muted-foreground">
            {clientName}
            {row.client?.name ? <span className="tabular"> · +{row.client.waId}</span> : null}
          </p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs font-medium">
          <StateIcon aria-hidden className={cn("size-3.5", state.tone)} />
          {state.label}
        </span>
      </div>

      <dl className="grid grid-cols-2 gap-x-6 gap-y-3 lg:grid-cols-3 xl:grid-cols-6">
        <Field label="Appointment">
          {row.appointment ? (
            <>
              {row.appointment.resource}
              <span className="block text-xs text-muted-foreground tabular">
                {utc(row.appointment.startsAt)}
              </span>
            </>
          ) : (
            <span className="text-muted-foreground">Not linked</span>
          )}
        </Field>
        <Field label="Package">
          {row.packageName ?? "Unknown"}
          <span className="block text-xs text-muted-foreground tabular">
            {row.photoLimit ?? "?"} photos · {row.photoCount} in gallery
          </span>
        </Field>
        <Field label="Selected">
          <span className="tabular" data-testid="selected-count">
            {row.selectedCount} of {row.photoLimit ?? "?"}
          </span>
          {row.confirmedAt ? (
            <span className="block text-xs text-muted-foreground tabular">
              confirmed {utc(row.confirmedAt)}
            </span>
          ) : null}
        </Field>
        <Field label={row.state === "expired" ? "Expired" : "Expires"}>
          <span className="tabular">{utc(row.expiresAt)}</span>
        </Field>
        <Field label="Download events">
          <ul className="flex flex-col font-mono text-xs">
            {DOWNLOAD_STAGES.map((stage) => (
              <li key={stage} className="flex justify-between gap-3">
                <span className="text-muted-foreground">{stage}</span>
                <span className="tabular">{row.downloads[stage]}</span>
              </li>
            ))}
          </ul>
        </Field>
        <Field label="Reminders recorded">
          {row.reminders.length === 0 ? (
            <span className="text-muted-foreground">None</span>
          ) : (
            <ul className="flex flex-col text-xs" data-testid="reminders">
              {row.reminders.map((r) => (
                <li key={r.kind}>
                  <span className="font-mono">{r.kind}</span>{" "}
                  <span className="text-muted-foreground tabular">{utc(r.createdAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </Field>
      </dl>

      <IssueLinkButton galleryId={row.id} galleryTitle={row.title} expired={row.state === "expired"} />
    </li>
  );
}

function GallerySkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-busy="true">
      <Skeleton className="h-5 w-72" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="h-24 rounded-xl" />
        ))}
      </div>
      {Array.from({ length: 3 }, (_, i) => (
        <Skeleton key={i} className="h-40 rounded-xl" />
      ))}
    </div>
  );
}
