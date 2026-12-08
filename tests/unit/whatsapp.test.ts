import { describe, expect, it } from "vitest";
import { buildPayload, parseWebhook, signBody, verifySignature } from "../../supabase/functions/_shared/whatsapp.ts";

const secret = "test-app-secret";

describe("webhook signature", () => {
  it("accepts the exact body signed with the app secret", async () => {
    const body = JSON.stringify(buildPayload({ phoneNumberId: "100000000000001", from: "15550000001", wamid: "wamid.1", text: "hi" }));
    expect(await verifySignature(body, `sha256=${await signBody(body, secret)}`, secret)).toBe(true);
  });

  it("rejects a body changed after signing", async () => {
    const body = '{"a":1}';
    const sig = await signBody(body, secret);
    expect(await verifySignature('{"a":2}', `sha256=${sig}`, secret)).toBe(false);
  });

  it("rejects a missing header, a wrong prefix and a missing secret", async () => {
    const body = "{}";
    const sig = await signBody(body, secret);
    expect(await verifySignature(body, null, secret)).toBe(false);
    expect(await verifySignature(body, `sha1=${sig}`, secret)).toBe(false);
    expect(await verifySignature(body, `sha256=${sig}`, undefined)).toBe(false);
    expect(await verifySignature(body, `sha256=${sig}`, "")).toBe(false);
  });

  it("rejects a signature made with another secret", async () => {
    const body = "{}";
    expect(await verifySignature(body, `sha256=${await signBody(body, "other")}`, secret)).toBe(false);
  });
});

describe("webhook parsing", () => {
  it("normalizes a text message with the destination phone_number_id", () => {
    const r = parseWebhook(buildPayload({ phoneNumberId: "100000000000002", from: "5511999990000", profileName: "Lia", wamid: "wamid.2", text: "hello" }));
    expect(r).toMatchObject({ ok: true, messages: [{ phone_number_id: "100000000000002", wamid: "wamid.2", from: "5511999990000", profile_name: "Lia", type: "text", text: "hello" }] });
  });

  it("normalizes an interactive button reply", () => {
    const r = parseWebhook(buildPayload({ phoneNumberId: "100000000000002", from: "5511999990000", wamid: "wamid.3", reply: { id: "offer:x:reject", title: "Another time" } }));
    expect(r).toMatchObject({ ok: true, messages: [{ type: "button_reply", reply_id: "offer:x:reject", reply_title: "Another time" }] });
  });

  it("keeps unsupported message types visible instead of dropping them", () => {
    const p = buildPayload({ phoneNumberId: "1000000001", from: "5511999990000", wamid: "wamid.4", text: "x" });
    (p.entry[0].changes[0].value as { messages: unknown[] }).messages = [{ from: "5511999990000", id: "wamid.4", type: "image", image: { id: "m1" } }];
    expect(parseWebhook(p)).toMatchObject({ ok: true, messages: [{ type: "unsupported", wamid: "wamid.4" }] });
  });

  it("counts delivery statuses without treating them as messages", () => {
    const p = buildPayload({ phoneNumberId: "1000000001", from: "5511999990000", wamid: "wamid.5", text: "x" });
    const value = p.entry[0].changes[0].value as Record<string, unknown>;
    delete value.messages;
    value.statuses = [{ id: "wamid.out", status: "delivered" }];
    expect(parseWebhook(p)).toEqual({ ok: true, messages: [], statuses: 1 });
  });

  it("refuses payloads that are not WhatsApp Business webhooks", () => {
    expect(parseWebhook(null).ok).toBe(false);
    expect(parseWebhook({ object: "page", entry: [] }).ok).toBe(false);
    expect(parseWebhook({ object: "whatsapp_business_account", entry: [{ id: "1", changes: [{ field: "messages", value: { messaging_product: "whatsapp" } }] }] }).ok).toBe(false);
  });
});
