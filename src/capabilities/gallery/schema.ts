// Shapes at the gallery-access boundary. Mirrors the replies built in
// supabase/functions/gallery-access/index.ts and public.gallery_view().
import { z } from "zod";

/** 256 random bits, base64url without padding: what issue_gallery_link returns. */
export const galleryToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

export const galleryPhoto = z.object({
  id: z.uuid(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  position: z.number().int(),
  alt: z.string(),
  selected: z.boolean(),
  url: z.string().url().nullable(),
});
export type GalleryPhoto = z.infer<typeof galleryPhoto>;

export const galleryView = z.object({
  gallery: z.object({
    title: z.string(),
    business: z.object({
      name: z.string(),
      brand: z.object({ color: z.string().optional() }).passthrough().nullable(),
      timezone: z.string(),
    }),
    client_first_name: z.string(),
    status: z.enum(["active", "confirmed"]),
    expires_at: z.string(),
    confirmed_at: z.string().nullable(),
    photo_limit: z.number().int().positive(),
    package: z.string(),
    selected_count: z.number().int().nonnegative(),
  }),
  photos: z.array(galleryPhoto),
  url_expires_in: z.number().int().positive(),
});
export type GalleryView = z.infer<typeof galleryView>;

export const selectReply = z.object({ selected_count: z.number().int().nonnegative() });

export const confirmReply = z.object({
  status: z.literal("confirmed"),
  confirmed_at: z.string(),
  selected_count: z.number().int().nonnegative().optional(),
});

export const downloadReply = z.object({
  url: z.string().url(),
  expires_in: z.number().int().positive(),
  stage: z.literal("url_issued"),
});

export const errorReply = z.object({ error: z.string(), code: z.string().optional() });
