// The public gallery through the real Edge Function and storage.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { beforeAll, describe, expect, it } from "vitest";

const API_URL = process.env.API_URL!;
const KEY = process.env.PUBLISHABLE_KEY!;
const FN = `${API_URL}/functions/v1/gallery-access`;

const call = async (body: unknown) => {
  const res = await fetch(FN, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  return { status: res.status, body: await res.json() };
};

type Photo = { id: string; url: string; selected: boolean };
let token = "";
let expiredToken = "";
let photos: Photo[] = [];
let staff: SupabaseClient;

beforeAll(async () => {
  staff = createClient(API_URL, KEY, { auth: { persistSession: false } });
  await staff.auth.signInAnonymously();
  await staff.rpc("provision_sandbox");
  const { data: galleries } = await staff.from("galleries").select("id, title");
  const fresh = galleries!.find((g) => g.title.startsWith("Portrait"))!;
  const expired = galleries!.find((g) => g.title.startsWith("Headshots"))!;
  token = (await staff.rpc("issue_gallery_link", { p_gallery_id: fresh.id })).data.token;
  expiredToken = (await staff.rpc("issue_gallery_link", { p_gallery_id: expired.id })).data.token;
});

describe("gallery link", () => {
  it("opens without an account and returns short-lived signed photo URLs", async () => {
    const r = await call({ action: "view", token });
    expect(r.status).toBe(200);
    photos = r.body.photos;
    expect(photos).toHaveLength(24);
    expect(r.body.url_expires_in).toBe(300);
    const img = await fetch(photos[0].url);
    expect(img.status).toBe(200);
    expect(img.headers.get("content-type")).toBe("image/webp");
  });

  it("keeps the bucket private: the object path alone gives nothing", async () => {
    const res = await fetch(`${API_URL}/storage/v1/object/public/demo-assets/demo/photo-01.webp`);
    expect(res.status).toBeGreaterThanOrEqual(400);
  });

  it("answers an expired link exactly like an unknown one", async () => {
    const a = await call({ action: "view", token: expiredToken });
    const b = await call({ action: "view", token: "A".repeat(43) });
    expect([a.status, a.body]).toEqual([b.status, b.body]);
    expect(a.status).toBe(404);
  });

  it("enforces the package limit under 12 parallel selects: exactly 10 succeed", async () => {
    const results = await Promise.all(
      photos.slice(0, 12).map((p) => call({ action: "select", token, photo_id: p.id, selected: true })),
    );
    expect(results.filter((r) => r.status === 200)).toHaveLength(10);
    expect(results.filter((r) => r.status === 409).every((r) => r.body.code === "MO008")).toBe(true);
    const v = await call({ action: "view", token });
    expect(v.body.gallery.selected_count).toBe(10);
  });

  it("issues a download link and records only that the link was issued", async () => {
    const r = await call({ action: "download", token, photo_id: photos[0].id });
    expect(r.body).toMatchObject({ stage: "url_issued", expires_in: 60 });
    expect((await fetch(r.body.url)).status).toBe(200);
  });

  it("streams a ZIP and records server_completed only after the last byte", async () => {
    const res = await fetch(`${FN}?token=${token}`);
    expect(res.headers.get("content-type")).toBe("application/zip");
    const bytes = new Uint8Array(await res.arrayBuffer());
    expect([bytes[0], bytes[1]]).toEqual([0x50, 0x4b]); // "PK"
    expect(bytes.length).toBeGreaterThan(24 * 1000);
    let stages: string[] = [];
    for (let i = 0; i < 20 && !stages.includes("server_completed"); i++) {
      const { data } = await staff.from("gallery_download_events").select("stage").eq("kind", "zip");
      stages = (data ?? []).map((d) => d.stage);
      if (!stages.includes("server_completed")) await new Promise((r) => setTimeout(r, 100));
    }
    expect(stages.sort()).toEqual(["initiated", "server_completed"]);
  });

  it("locks the selection after confirmation", async () => {
    expect((await call({ action: "confirm", token })).body.status).toBe("confirmed");
    const r = await call({ action: "select", token, photo_id: photos[0].id, selected: false });
    expect(r.status).toBe(409);
    expect(r.body.code).toBe("MO009");
  });
});
