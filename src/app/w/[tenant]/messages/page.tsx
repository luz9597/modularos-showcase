import { Suspense } from "react";
import type { Metadata } from "next";
import { io } from "next/cache";
import Link from "next/link";
import { notFound } from "next/navigation";
import { randomInt } from "node:crypto";
import { InboxIcon } from "lucide-react";

import {
  listConversations,
  listDestinations,
  listMessages,
  type MessageRow,
} from "@/capabilities/messaging/inbox";
import { Simulator } from "@/capabilities/messaging/ui/simulator";
import { liveModelStatus } from "@/capabilities/messaging/demo-inbound";
import { createClient } from "@/lib/supabase/server";
import { getWorkspace } from "@/capabilities/tenancy/server/shell";
import { ChatPreview } from "@/components/product/chat-preview";
import { EmptyState } from "@/components/product/empty-state";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Messages" };

export default function MessagesPage({
  params,
  searchParams,
}: {
  params: Promise<{ tenant: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_26rem] 2xl:grid-cols-[minmax(0,1fr)_34rem]">
      <section aria-labelledby="simulator-heading" className="flex min-w-0 flex-col gap-3 xl:order-2">
        <h2 id="simulator-heading" className="text-sm font-semibold">
          WhatsApp simulator
        </h2>
        <Suspense fallback={<Skeleton className="h-80 rounded-xl" />}>
          <SimulatorLoader params={params} />
        </Suspense>
      </section>
      <section aria-labelledby="inbox-heading" className="flex min-w-0 flex-col gap-3 xl:order-1">
        <h2 id="inbox-heading" className="text-sm font-semibold">
          Inbox
        </h2>
        <Suspense fallback={<Skeleton className="h-80 rounded-xl" />}>
          <Inbox params={params} searchParams={searchParams} />
        </Suspense>
      </section>
    </div>
  );
}

async function SimulatorLoader({ params }: { params: Promise<{ tenant: string }> }) {
  const { tenant } = await params;
  const destinations = await listDestinations();
  const live = await liveModelStatus(await createClient()).catch(() => null);
  // A fresh random default per request, kept out of the prerendered shell.
  await io();
  const initialCustomer = `55119${String(randomInt(0, 10_000_000)).padStart(7, "0")}`;
  return (
    <Simulator
      destinations={destinations.map(({ phoneNumberId, displayPhone, name, slug }) => ({
        phoneNumberId,
        displayPhone,
        name,
        slug,
      }))}
      currentSlug={tenant}
      initialCustomer={initialCustomer}
      liveModel={live?.live_available ? live.live_model : null}
    />
  );
}

const time = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "UTC",
});

function buttonsOf(row: MessageRow) {
  const raw = row.payload.buttons;
  if (!Array.isArray(raw)) return undefined;
  return raw.filter(
    (b): b is { id: string; title: string } =>
      typeof b === "object" && b !== null && typeof b.id === "string" && typeof b.title === "string",
  );
}

async function Inbox({
  params,
  searchParams,
}: {
  params: Promise<{ tenant: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ tenant }, query] = await Promise.all([params, searchParams]);
  const workspace = await getWorkspace(tenant);
  if (!workspace) notFound();
  const conversations = await listConversations(workspace.id);
  if (conversations.length === 0) {
    return (
      <EmptyState
        icon={InboxIcon}
        title="No conversations yet"
        description="Send a message from the simulator to start one."
      />
    );
  }
  const requested = typeof query.c === "string" ? query.c : undefined;
  const selected = conversations.find((c) => c.id === requested) ?? conversations[0];
  const messages = await listMessages(workspace.id, selected.id);
  const contactName = (c: (typeof conversations)[number]) =>
    c.contacts?.name ?? (c.contacts ? `+${c.contacts.wa_id}` : "Unknown contact");

  return (
    <div className="grid gap-3 md:grid-cols-[15rem_minmax(0,1fr)]">
      <nav aria-label="Conversations" className="min-w-0">
        <ul className="flex max-h-[28rem] flex-col overflow-y-auto rounded-xl border bg-card p-1 max-md:max-h-56">
          {conversations.map((c) => {
            const active = c.id === selected.id;
            return (
              <li key={c.id}>
                <Link
                  href={`/w/${tenant}/messages?c=${c.id}`}
                  scroll={false}
                  aria-current={active ? "true" : undefined}
                  className={cn(
                    "flex min-h-11 flex-col justify-center rounded-lg px-2.5 py-1.5 outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-0",
                    active ? "bg-muted" : "hover:bg-muted",
                  )}
                >
                  <span className="truncate text-sm font-medium">{contactName(c)}</span>
                  <span className="truncate text-xs text-muted-foreground tabular">
                    {c.contacts ? `+${c.contacts.wa_id}` : ""} · {time.format(new Date(c.last_message_at))}
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
      <div className="flex min-w-0 flex-col gap-2">
        <p className="text-sm">
          <span className="font-medium">{contactName(selected)}</span>{" "}
          <span className="text-muted-foreground">· times in UTC · synthetic data</span>
        </p>
        <ChatPreview
          label={`Conversation with ${contactName(selected)}`}
          brandColor={workspace.brandColor}
          className="max-h-[28rem] overflow-y-auto"
          messages={messages.map((m) => ({
            id: m.id,
            direction: m.direction,
            text: m.body || (m.kind === "button_reply" ? "(button reply)" : ""),
            time: time.format(new Date(m.created_at)),
            buttons: m.direction === "outbound" ? buttonsOf(m) : undefined,
          }))}
        />
      </div>
    </div>
  );
}
