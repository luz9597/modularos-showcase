import "server-only";

import { io } from "next/cache";
import { z } from "zod";

import { createClient } from "@/lib/supabase/server";

export const DOWNLOAD_STAGES = ["initiated", "url_issued", "server_completed"] as const;
export type DownloadStage = (typeof DOWNLOAD_STAGES)[number];
export type GalleryState = "open" | "confirmed" | "expired";

const one = <T extends z.ZodType>(schema: T) =>
  // PostgREST embeds a to-one relation as an object; accept a one-element array too.
  z.union([schema, z.array(schema).max(1).transform((rows) => rows[0] ?? null)]).nullable();

const galleryRows = z.array(
  z.object({
    id: z.uuid(),
    title: z.string(),
    status: z.enum(["active", "confirmed"]),
    created_at: z.string(),
    expires_at: z.string(),
    confirmed_at: z.string().nullable(),
    contacts: one(z.object({ name: z.string().nullable(), wa_id: z.string() })),
    packages: one(z.object({ name: z.string(), photo_limit: z.number().int() })),
    appointments: one(
      z.object({ slots: one(z.object({ starts_at: z.string(), resource_label: z.string() })) }),
    ),
  }),
);

const capabilityConfig = z.object({ reminder_hours: z.coerce.number().int().positive().optional() });

const idRows = z.array(z.object({ gallery_id: z.uuid() }));
const downloadRows = z.array(
  z.object({
    gallery_id: z.uuid(),
    kind: z.enum(["single", "zip"]),
    stage: z.enum(DOWNLOAD_STAGES),
  }),
);
const reminderRows = z.array(
  z.object({ gallery_id: z.uuid(), kind: z.string(), created_at: z.string() }),
);

export interface GalleryOverviewRow {
  id: string;
  title: string;
  state: GalleryState;
  createdAt: string;
  expiresAt: string;
  confirmedAt: string | null;
  client: { name: string | null; waId: string } | null;
  appointment: { startsAt: string; resource: string } | null;
  packageName: string | null;
  photoLimit: number | null;
  photoCount: number;
  selectedCount: number;
  downloads: Record<DownloadStage, number>;
  reminders: { kind: string; createdAt: string }[];
}

export interface GalleryOverview {
  rows: GalleryOverviewRow[];
  /** From the workspace's gallery capability config; the SQL job uses the same value. */
  reminderHours: number;
  /** The server clock used to compute "expired", so the page states what it compared against. */
  now: string;
}

function countBy<T>(rows: T[], key: (row: T) => string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(key(row), (counts.get(key(row)) ?? 0) + 1);
  return counts;
}

function fail(what: string, error: { message: string }): never {
  throw new Error(`Could not load ${what}: ${error.message}`);
}

/**
 * Every gallery of one workspace with its selection, download and reminder history,
 * read through RLS as the signed-in visitor. The token hash is not readable (column grants).
 */
export async function getGalleryOverview(tenantId: string): Promise<GalleryOverview> {
  const supabase = await createClient();
  const [capability, galleries, photos, selections, downloads, reminders] = await Promise.all([
    supabase
      .from("tenant_capabilities")
      .select("config")
      .eq("tenant_id", tenantId)
      .eq("capability_key", "gallery")
      .maybeSingle(),
    supabase
      .from("galleries")
      .select(
        "id, title, status, created_at, expires_at, confirmed_at, contacts(name, wa_id), packages(name, photo_limit), appointments(slots(starts_at, resource_label))",
      )
      .eq("tenant_id", tenantId)
      .order("expires_at", { ascending: false }),
    supabase.from("gallery_photos").select("gallery_id").eq("tenant_id", tenantId),
    supabase.from("gallery_selections").select("gallery_id").eq("tenant_id", tenantId),
    supabase
      .from("gallery_download_events")
      .select("gallery_id, kind, stage")
      .eq("tenant_id", tenantId),
    supabase
      .from("gallery_reminders")
      .select("gallery_id, kind, created_at")
      .eq("tenant_id", tenantId)
      .order("created_at"),
  ]);
  if (capability.error) fail("gallery settings", capability.error);
  if (galleries.error) fail("galleries", galleries.error);
  if (photos.error) fail("gallery photos", photos.error);
  if (selections.error) fail("selections", selections.error);
  if (downloads.error) fail("download events", downloads.error);
  if (reminders.error) fail("reminders", reminders.error);

  const photoCounts = countBy(idRows.parse(photos.data ?? []), (r) => r.gallery_id);
  const selectionCounts = countBy(idRows.parse(selections.data ?? []), (r) => r.gallery_id);
  const downloadCounts = countBy(downloadRows.parse(downloads.data ?? []), (r) => `${r.gallery_id}:${r.stage}`);
  const reminderList = reminderRows.parse(reminders.data ?? []);

  // "Expired" is computed against the request time.
  await io();
  const now = Date.now();

  const rows = galleryRows.parse(galleries.data ?? []).map((g): GalleryOverviewRow => {
    const expired = new Date(g.expires_at).getTime() <= now;
    const slot = g.appointments?.slots ?? null;
    return {
      id: g.id,
      title: g.title,
      state: expired ? "expired" : g.status === "confirmed" ? "confirmed" : "open",
      createdAt: g.created_at,
      expiresAt: g.expires_at,
      confirmedAt: g.confirmed_at,
      client: g.contacts ? { name: g.contacts.name, waId: g.contacts.wa_id } : null,
      appointment: slot ? { startsAt: slot.starts_at, resource: slot.resource_label } : null,
      packageName: g.packages?.name ?? null,
      photoLimit: g.packages?.photo_limit ?? null,
      photoCount: photoCounts.get(g.id) ?? 0,
      selectedCount: selectionCounts.get(g.id) ?? 0,
      downloads: {
        initiated: downloadCounts.get(`${g.id}:initiated`) ?? 0,
        url_issued: downloadCounts.get(`${g.id}:url_issued`) ?? 0,
        server_completed: downloadCounts.get(`${g.id}:server_completed`) ?? 0,
      },
      reminders: reminderList
        .filter((r) => r.gallery_id === g.id)
        .map((r) => ({ kind: r.kind, createdAt: r.created_at })),
    };
  });

  const config = capabilityConfig.safeParse(capability.data?.config ?? {});
  const reminderHours = (config.success ? config.data.reminder_hours : undefined) ?? 48;
  return { rows, reminderHours, now: new Date(now).toISOString() };
}
