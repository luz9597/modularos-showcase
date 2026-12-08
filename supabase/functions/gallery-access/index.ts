// Public client gallery. No account: the link token is the credential. Every call goes
// through a token-scoped SQL function; storage objects stay private and are reachable
// only through short-lived signed URLs issued after that check.
import { z } from "zod";
import { downloadZip } from "client-zip";
import { adminClient, json, rpc, RpcError } from "../_shared/db.ts";

const BUCKET = "demo-assets";
const VIEW_URL_SECONDS = 300;
const DOWNLOAD_URL_SECONDS = 60;
const ALLOWED_ORIGINS = (Deno.env.get("ALLOWED_ORIGINS") ?? "*").split(",").map((s) => s.trim());

const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const request = z.discriminatedUnion("action", [
  z.object({ action: z.literal("view"), token }),
  z.object({ action: z.literal("select"), token, photo_id: z.uuid(), selected: z.boolean() }),
  z.object({ action: z.literal("confirm"), token }),
  z.object({ action: z.literal("download"), token, photo_id: z.uuid() }),
]);

interface Photo {
  id: string;
  storage_path: string;
  width: number;
  height: number;
  position: number;
  alt: string;
  selected: boolean;
}
interface View {
  gallery: Record<string, unknown>;
  photos: Photo[];
}

function cors(req: Request): Record<string, string> {
  const origin = req.headers.get("origin") ?? "";
  const allow = ALLOWED_ORIGINS.includes("*") ? "*" : ALLOWED_ORIGINS.includes(origin) ? origin : "null";
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Cache-Control": "no-store",
    Vary: "Origin",
  };
}

// Inside the local stack the runtime reaches storage through an internal host name; a
// browser cannot. PUBLIC_SUPABASE_URL (local only) rewrites signed URLs to the public origin.
function publicUrl(signed: string): string {
  const base = Deno.env.get("PUBLIC_SUPABASE_URL");
  if (!base) return signed;
  const u = new URL(signed);
  const p = new URL(base);
  u.protocol = p.protocol;
  u.host = p.host;
  return u.toString();
}

// Invalid, expired and unknown tokens all look the same from outside.
const unavailable = (headers: Record<string, string>) => json({ error: "gallery not available" }, 404, headers);

Deno.serve(async (req) => {
  const headers = cors(req);
  if (req.method === "OPTIONS") return new Response(null, { headers });
  const admin = adminClient();

  try {
    // ZIP: a plain GET so the browser's own download manager handles it.
    if (req.method === "GET") {
      const url = new URL(req.url);
      const t = token.safeParse(url.searchParams.get("token"));
      if (!t.success) return unavailable(headers);
      const view = await rpc<View>(admin, "gallery_view", { p_token: t.data });
      await rpc(admin, "gallery_record_download", { p_token: t.data, p_photo_id: null, p_kind: "zip", p_stage: "initiated" });

      async function* files() {
        for (const p of view.photos) {
          const { data, error } = await admin.storage.from(BUCKET).download(p.storage_path);
          if (error || !data) throw new Error(`missing object ${p.storage_path}`);
          yield { name: `photo-${String(p.position).padStart(2, "0")}.webp`, input: data };
        }
      }
      const zip = downloadZip(files());
      // "server_completed" is recorded only after the last byte has been handed to the network.
      const tracked = zip.body!.pipeThrough(new TransformStream({
        async flush() {
          await rpc(admin, "gallery_record_download", {
            p_token: t.data, p_photo_id: null, p_kind: "zip", p_stage: "server_completed",
          }).catch(() => undefined);
        },
      }));
      return new Response(tracked, {
        headers: {
          ...headers,
          "Content-Type": "application/zip",
          "Content-Disposition": `attachment; filename="gallery.zip"`,
        },
      });
    }

    if (req.method !== "POST") return json({ error: "method not allowed" }, 405, headers);
    const parsed = request.safeParse(await req.json().catch(() => null));
    if (!parsed.success) return json({ error: "invalid request" }, 400, headers);
    const input = parsed.data;

    switch (input.action) {
      case "view": {
        const view = await rpc<View>(admin, "gallery_view", { p_token: input.token });
        const { data: signed, error } = await admin.storage
          .from(BUCKET)
          .createSignedUrls([...new Set(view.photos.map((p) => p.storage_path))], VIEW_URL_SECONDS);
        if (error) throw new Error("could not sign photo URLs");
        const urls = new Map(signed.map((s) => [s.path, publicUrl(s.signedUrl)]));
        return json({
          gallery: view.gallery,
          photos: view.photos.map(({ storage_path, ...p }) => ({ ...p, url: urls.get(storage_path) ?? null })),
          url_expires_in: VIEW_URL_SECONDS,
        }, 200, headers);
      }
      case "select":
        return json(await rpc(admin, "gallery_select", {
          p_token: input.token, p_photo_id: input.photo_id, p_selected: input.selected,
        }), 200, headers);
      case "confirm":
        return json(await rpc(admin, "gallery_confirm", { p_token: input.token }), 200, headers);
      case "download": {
        const view = await rpc<View>(admin, "gallery_view", { p_token: input.token });
        const photo = view.photos.find((p) => p.id === input.photo_id);
        if (!photo) return unavailable(headers);
        const { data, error } = await admin.storage.from(BUCKET).createSignedUrl(photo.storage_path, DOWNLOAD_URL_SECONDS, {
          download: `photo-${String(photo.position).padStart(2, "0")}.webp`,
        });
        if (error || !data) throw new Error("could not sign download URL");
        await rpc(admin, "gallery_record_download", {
          p_token: input.token, p_photo_id: photo.id, p_kind: "single", p_stage: "url_issued",
        });
        // The server knows it issued the link; it cannot know the file was saved.
        return json({ url: publicUrl(data.signedUrl), expires_in: DOWNLOAD_URL_SECONDS, stage: "url_issued" }, 200, headers);
      }
    }
  } catch (e) {
    if (e instanceof RpcError) {
      if (e.code === "MO009" && e.message === "gallery not available") return unavailable(headers);
      const status = e.code === "MO008" || e.code === "MO009" ? 409 : e.code === "MO010" ? 429 : 400;
      return json({ error: e.message, code: e.code }, status, headers);
    }
    console.error("gallery-access failed", e instanceof Error ? e.message : e);
    return json({ error: "internal error" }, 500, headers);
  }
});
