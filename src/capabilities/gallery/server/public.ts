import "server-only";

import { cache } from "react";
import { connection } from "next/server";

import { GalleryAccessError, viewGallery } from "../access";
import type { GalleryView } from "../schema";

export type PublicGalleryLoad =
  | { kind: "ok"; view: GalleryView; now: number }
  /** Unknown, replaced or expired: indistinguishable on purpose. */
  | { kind: "unavailable" }
  /** The service failed. Says nothing about the token. */
  | { kind: "error" };

/**
 * First paint of /g/[token]: one call to gallery-access, signed URLs included. Cached per
 * request, so the page title and the page body share that one call.
 */
export const loadPublicGallery = cache(async (token: string): Promise<PublicGalleryLoad> => {
  await connection();
  try {
    const view = await viewGallery(token);
    return { kind: "ok", view, now: Date.now() };
  } catch (error) {
    if (error instanceof GalleryAccessError && (error.kind === "unavailable" || error.kind === "refused")) {
      return { kind: "unavailable" };
    }
    return { kind: "error" };
  }
});
