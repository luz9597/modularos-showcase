// Isolation Lab: the lab_runner login really is powerless, and live probes through
// lab-probe are refused at the layer they claim, then rolled back.
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { Client } from "pg";
import { describe, expect, it } from "vitest";
import type { ProbeOutcome } from "../../supabase/functions/_shared/probes.ts";

const API_URL = process.env.API_URL!;
const KEY = process.env.PUBLISHABLE_KEY!;
const FUNCTIONS = `${API_URL}/functions/v1`;
const DB_URL = new URL(process.env.DB_URL!);

async function visitor(): Promise<{ client: SupabaseClient; token: string }> {
  const client = createClient(API_URL, KEY, { auth: { persistSession: false } });
  const { data, error } = await client.auth.signInAnonymously();
  if (error || !data.session) throw error ?? new Error("no session");
  const { error: pErr } = await client.rpc("provision_sandbox");
  if (pErr) throw pErr;
  return { client, token: data.session.access_token };
}

interface Scope {
  personas: { principal_id: string; tenant_id: string; slug: string }[];
  tenants: { tenant_id: string; slug: string }[];
}

async function probe(token: string | null, body: unknown) {
  const res = await fetch(`${FUNCTIONS}/lab-probe`, {
    method: "POST",
    headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), apikey: KEY, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  return { status: res.status, body: await res.json() };
}

describe("lab_runner login", () => {
  it("can do nothing as itself and can only become authenticated", async () => {
    const db = new Client({
      host: DB_URL.hostname, port: Number(DB_URL.port), database: "postgres",
      user: "lab_runner", password: process.env.LAB_RUNNER_PASSWORD,
    });
    await db.connect();
    const code = async (sql: string) => {
      try {
        await db.query(sql);
        return "ok";
      } catch (e) {
        return (e as { code?: string }).code;
      }
    };
    try {
      expect(await code("select count(*) from public.tenants")).toBe("42501");
      expect(await code("set role service_role")).toBe("42501");
      expect(await code("set role postgres")).toBe("42501");
      expect(await code("set role supabase_admin")).toBe("42501");
      expect(await code("set role authenticated")).toBe("ok");
    } finally {
      await db.end();
    }
  });
});

describe("lab-probe", () => {
  it("refuses a caller without a session", async () => {
    expect((await probe(null, { persona_id: crypto.randomUUID(), target_tenant_id: crypto.randomUUID() })).status).toBe(401);
  });

  it("runs every probe as a persona against another business: all blocked, nothing kept", async () => {
    const { client, token } = await visitor();
    const { data } = await client.rpc("lab_personas");
    const scope = data as Scope;
    const persona = scope.personas[0];
    const target = scope.tenants.find((t) => t.tenant_id !== persona.tenant_id)!;

    const before = await client.from("slots").select("id, resource_label, status").eq("tenant_id", target.tenant_id).order("id");
    const res = await probe(token, { persona_id: persona.principal_id, target_tenant_id: target.tenant_id });
    expect(res.status).toBe(200);
    const results = res.body.results as ProbeOutcome[];
    expect(results.length).toBeGreaterThanOrEqual(10);
    for (const r of results) expect([r.probe, r.verdict]).not.toEqual([r.probe, "leak"]);

    const byId = Object.fromEntries(results.map((r) => [r.probe, r]));
    // Reads: real rows exist, the persona sees its own business and none of the target's.
    for (const id of ["read_contacts", "read_slots", "read_messages"]) {
      expect(byId[id].existing).toBeGreaterThan(0);
      expect(byId[id].own_rows).toBeGreaterThan(0);
      expect(byId[id].persona_rows).toBe(0);
      expect(byId[id]).toMatchObject({ verdict: "blocked", layer: "Row level security" });
    }
    // Writes: refused by the layer named, with the real error code.
    expect(byId.insert_contact).toMatchObject({ verdict: "blocked", layer: "Table privileges", error: { code: "42501" } });
    expect(byId.update_slots).toMatchObject({ verdict: "blocked", layer: "Table privileges" });
    expect(byId.delete_messages).toMatchObject({ verdict: "blocked", layer: "Table privileges" });
    expect(byId.withdraw_slot_rpc).toMatchObject({ verdict: "blocked", layer: "SQL function check", error: { code: "42501" } });

    const after = await client.from("slots").select("id, resource_label, status").eq("tenant_id", target.tenant_id).order("id");
    expect(after.data).toEqual(before.data);
  });

  it("refuses a persona or business from another visitor's sandbox", async () => {
    const a = await visitor();
    const b = await visitor();
    const scopeA = (await a.client.rpc("lab_personas")).data as Scope;
    const scopeB = (await b.client.rpc("lab_personas")).data as Scope;
    const foreignPersona = await probe(a.token, {
      persona_id: scopeB.personas[0].principal_id, target_tenant_id: scopeA.tenants[1].tenant_id,
    });
    expect(foreignPersona.status).toBe(403);
    const foreignTarget = await probe(a.token, {
      persona_id: scopeA.personas[0].principal_id, target_tenant_id: scopeB.tenants[1].tenant_id,
    });
    expect(foreignTarget.status).toBe(403);
  });

  it("refuses a target that is the persona's own business", async () => {
    const { client, token } = await visitor();
    const scope = (await client.rpc("lab_personas")).data as Scope;
    const res = await probe(token, { persona_id: scope.personas[0].principal_id, target_tenant_id: scope.personas[0].tenant_id });
    expect(res.status).toBe(400);
  });
});
