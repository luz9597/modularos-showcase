import { Suspense } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { HistoryIcon, RouteIcon } from "lucide-react";

import { decisionLabel } from "@/capabilities/booking/ui/labels";
import { actionDetail, actionLabel, actorLabel } from "@/capabilities/tenancy/activity-labels";
import { currentUserId, getRecentActivity } from "@/capabilities/tenancy/server/activity";
import {
  getOverviewStats,
  getRecentRoutingEvents,
} from "@/capabilities/tenancy/server/overview";
import { getWorkspace } from "@/capabilities/tenancy/server/shell";
import { EmptyState } from "@/components/product/empty-state";
import { StatTile } from "@/components/product/stat-tile";
import { StatusIcon } from "@/components/product/status";
import { Skeleton } from "@/components/ui/skeleton";

export const metadata: Metadata = { title: "Overview" };

const SOURCE = "from your sandbox";

export default function WorkspaceOverviewPage({
  params,
}: {
  params: Promise<{ tenant: string }>;
}) {
  return (
    <div className="flex max-w-5xl flex-col gap-6">
      <Suspense fallback={<OverviewSkeleton />}>
        <Overview params={params} />
      </Suspense>
    </div>
  );
}

function formatTime(iso: string) {
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
  }).format(new Date(iso));
}

async function Overview({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  const workspace = await getWorkspace(tenant);
  if (!workspace) notFound();
  const [stats, events, activity, userId] = await Promise.all([
    getOverviewStats(workspace.id),
    getRecentRoutingEvents(workspace.id),
    getRecentActivity(workspace.id),
    currentUserId(),
  ]);

  return (
    <>
      <section aria-labelledby="stats-heading" className="flex flex-col gap-3">
        <h2 id="stats-heading" className="text-sm font-semibold">
          {workspace.name} in numbers
        </h2>
        <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
          <StatTile label="Conversations" value={stats.conversations} source={SOURCE} />
          <StatTile label="Open booking requests" value={stats.openBookingRequests} source={SOURCE} />
          <StatTile label="Appointments" value={stats.appointments} source={SOURCE} />
          <StatTile label="Open slots, next 7 days" value={stats.openSlotsNext7Days} source={SOURCE} />
          <StatTile label="AI decisions blocked by a guard" value={stats.blockedDecisions} source={SOURCE} />
        </div>
      </section>

      <section aria-labelledby="activity-heading" className="flex flex-col gap-3">
        <h2 id="activity-heading" className="text-sm font-semibold">
          Recent activity
        </h2>
        {activity.length === 0 ? (
          <EmptyState
            icon={HistoryIcon}
            title="No activity recorded yet"
            description="Changes made through the database functions of this business are recorded here."
          />
        ) : (
          <ol className="divide-y rounded-xl border bg-card" aria-label="Audit events, newest first">
            {activity.map((event) => {
              const label = actionLabel(event.action);
              const detail = actionDetail(event.action, event.data);
              return (
                <li
                  key={event.id}
                  data-action={event.action}
                  className="grid grid-cols-1 gap-y-0.5 px-3 py-2 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center sm:gap-x-3"
                >
                  <span className="flex min-w-0 flex-col">
                    <span className="text-sm font-medium">
                      {label ?? <code className="font-mono text-xs">{event.action}</code>}
                    </span>
                    <span className="truncate text-xs text-muted-foreground">
                      {actorLabel(event.actor, userId)}
                      {detail ? ` · ${detail}` : ""}
                      {label ? (
                        <>
                          {" · "}
                          <code className="font-mono">{event.action}</code>
                        </>
                      ) : null}
                    </span>
                  </span>
                  <span className="text-xs text-muted-foreground tabular">{formatTime(event.created_at)} UTC</span>
                </li>
              );
            })}
          </ol>
        )}
        <p className="text-xs text-muted-foreground">From audit_events in your sandbox, written by SQL functions only.</p>
      </section>

      <section aria-labelledby="events-heading" className="flex flex-col gap-3">
        <h2 id="events-heading" className="text-sm font-semibold">
          Recent routing events
        </h2>
        {events.length === 0 ? (
          <EmptyState
            icon={RouteIcon}
            title="No routing events yet"
            description="Messages sent from the simulator to this business appear here."
          />
        ) : (
          <ol className="divide-y rounded-xl border bg-card">
            {events.map((event) => (
              <li
                key={event.id}
                className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-x-3 gap-y-0.5 px-3 py-2 sm:grid-cols-[auto_10rem_minmax(0,1fr)_auto] sm:items-center"
              >
                <StatusIcon status={event.decision === "routed" ? "pass" : "blocked"} />
                <span className="text-sm font-medium">{decisionLabel(event.decision)}</span>
                <span className="col-start-2 truncate font-mono text-xs text-muted-foreground sm:col-start-auto">
                  {event.provider_message_id ?? "no message id"}
                </span>
                <span className="col-start-2 text-xs text-muted-foreground tabular sm:col-start-auto">
                  {event.source} · {formatTime(event.created_at)} UTC
                </span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </>
  );
}

function OverviewSkeleton() {
  return (
    <div className="flex flex-col gap-3" aria-busy="true">
      <Skeleton className="h-5 w-40" />
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-5">
        {Array.from({ length: 5 }, (_, i) => (
          <Skeleton key={i} className="h-24 rounded-xl" />
        ))}
      </div>
    </div>
  );
}
