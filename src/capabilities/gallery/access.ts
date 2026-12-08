// Client for the gallery-access Edge Function. The link token is the only credential:
// no Supabase session, no key. Runs on the server (first paint) and in the browser.
import type { z } from "zod";

import { supabaseEnv } from "@/lib/supabase/env";

import {
  confirmReply,
  downloadReply,
  errorReply,
  galleryToken,
  galleryView,
  selectReply,
  type GalleryView,
} from "./schema";

export type GalleryErrorKind =
  /** Unknown, replaced or expired link. The function answers all three identically. */
  | "unavailable"
  /** MO008: the package limit, enforced by the selection trigger. */
  | "limit"
  /** MO009: the selection is confirmed (or the gallery expired) and can no longer change. */
  | "locked"
  /** MO010: rate limited. */
  | "rate_limited"
  /** The database refused the request for another stated reason. */
  | "refused"
  /** Network failure or an unexpected reply. */
  | "failed";

export class GalleryAccessError extends Error {
  constructor(
    readonly kind: GalleryErrorKind,
    message: string,
    readonly status: number | null,
    readonly code: string | null,
  ) {
    super(message);
  }
}

export function isGalleryToken(value: string): boolean {
  return galleryToken.safeParse(value).success;
}

export function galleryFunctionUrl(): string {
  return `${supabaseEnv().url}/functions/v1/gallery-access`;
}

/** The ZIP stream. A plain GET so the browser's own download manager handles it. */
export function galleryZipUrl(token: string): string {
  return `${galleryFunctionUrl()}?token=${encodeURIComponent(token)}`;
}

function classify(status: number, code: string | undefined): GalleryErrorKind {
  if (status === 404) return "unavailable";
  if (code === "MO008") return "limit";
  if (code === "MO009") return "locked";
  if (status === 429 || code === "MO010") return "rate_limited";
  if (status >= 400 && status < 500) return "refused";
  return "failed";
}

async function call<T>(body: Record<string, unknown>, schema: z.ZodType<T>): Promise<T> {
  let response: Response;
  try {
    response = await fetch(galleryFunctionUrl(), {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      cache: "no-store",
    });
  } catch {
    throw new GalleryAccessError("failed", "The gallery could not be reached.", null, null);
  }
  const json: unknown = await response.json().catch(() => null);
  if (response.ok) {
    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      throw new GalleryAccessError("failed", "The gallery sent an unexpected reply.", response.status, null);
    }
    return parsed.data;
  }
  const detail = errorReply.safeParse(json);
  const code = detail.success ? detail.data.code : undefined;
  const message = detail.success ? detail.data.error : `Request failed with status ${response.status}`;
  throw new GalleryAccessError(classify(response.status, code), message, response.status, code ?? null);
}

export function viewGallery(token: string): Promise<GalleryView> {
  if (!isGalleryToken(token)) {
    // Same verdict the function gives an unknown token, without a round trip.
    return Promise.reject(new GalleryAccessError("unavailable", "gallery not available", 404, null));
  }
  return call({ action: "view", token }, galleryView);
}

export function selectPhoto(token: string, photoId: string, selected: boolean) {
  return call({ action: "select", token, photo_id: photoId, selected }, selectReply);
}

export function confirmSelection(token: string) {
  return call({ action: "confirm", token }, confirmReply);
}

/** Issues a 60-second signed URL for one photo. The server records "url_issued", nothing more. */
export function requestDownload(token: string, photoId: string) {
  return call({ action: "download", token, photo_id: photoId }, downloadReply);
}
