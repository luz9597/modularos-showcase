// Isolation Lab live probes. Authenticated by the caller's JWT (JWT verification on).
//
// 1. With the caller's own session, lab_personas() lists the personas and businesses of
//    the caller's sandbox (and applies the rate limit). The requested persona and target
//    must both come from that list.
// 2. Each predefined probe runs in its own transaction on a connection logged in as
//    lab_runner: set local role authenticated, set the persona's claims, run one
//    statement, roll back. Nothing a probe does is ever committed.
// 3. Existence counts for the target come from the caller's own session (the visitor
//    owns every business in their sandbox), so "zero rows" is compared to real rows.
import { z } from "zod";
import postgres from "postgres";
import { json, rpc, RpcError, userClient } from "../_shared/db.ts";
import {
  classifyRead, classifyWrite, PROBES, PROBE_IDS, type ProbeDefinition, type ProbeOutcome,
} from "../_shared/probes.ts";

const ALLOWED_ORIGINS = (Deno.env.get("ALLOWED_ORIGINS") ?? "*").split(",").map((s) => s.trim());

const request = z.object({
  persona_id: z.uuid(),
  target_tenant_id: z.uuid(),
  probes: z.array(z.enum(PROBE_IDS as [string, ...string[]])).min(1).max(PROBES.length).optional(),
});

const personas = z.object({
  sandbox_id: z.uuid(),
  personas: z.array(z.object({
    principal_id: z.uuid(), display_name: z.string(), tenant_id: z.uuid(), slug: z.string(), name: z.string(),
  })),
  tenants: z.array(z.object({ tenant_id: z.uuid(), slug: z.string(), name: z.string() })),
});

function cors(req: Request): Record<string, string> {
  const origin = req.headers.get("origin") ?? "";
  const allow = ALLOWED_ORIGINS.includes("*") ? "*" : ALLOWED_ORIGINS.includes(origin) ? origin : "null";
  return {
    "Access-Control-Allow-Origin": allow,
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    Vary: "Origin",
  };
}

let pool: postgres.Sql | null = null;
function lab(): postgres.Sql {
  const url = Deno.env.get("LAB_DB_URL");
  if (!url) throw new Error("missing environment variable LAB_DB_URL");
  pool ??= postgres(url, { max: 2, prepare: false, idle_timeout: 20, connect_timeout: 5, onnotice: () => {} });
  return pool;
}

class Rollback extends Error {}

/** Runs fn as the persona inside a transaction that is always rolled back. */
async function asPersona<T>(personaId: string, fn: (tx: postgres.TransactionSql) => Promise<T>): Promise<T> {
  let out: T | undefined;
  try {
    await lab().begin(async (tx) => {
      await tx`set local role authenticated`;
      await tx`select set_config('request.jwt.claims', ${JSON.stringify({ sub: personaId, role: "authenticated" })}, true)`;
      out = await fn(tx);
      throw new Rollback();
    });
  } catch (e) {
    if (!(e instanceof Rollback)) throw e;
  }
  return out as T;
}

type DbError = { code: string; message: string };
function dbError(e: unknown): DbError {
  const err = e as { code?: string; message?: string };
  return { code: err.code ?? "unknown", message: err.message ?? String(e) };
}

/** Runs one statement in a savepoint so a refusal does not abort the transaction. */
async function attempt<T>(tx: postgres.TransactionSql, run: () => Promise<T>): Promise<{ ok: T } | { error: DbError }> {
  try {
    return { ok: await tx.savepoint(() => run()) as T };
  } catch (e) {
    return { error: dbError(e) };
  }
}

Deno.serve(async (req) => {
  const headers = cors(req);
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405, headers);
  const authorization = req.headers.get("authorization");
  if (!authorization) return json({ error: "sign in first" }, 401, headers);

  let input: z.infer<typeof request>;
  try {
    input = request.parse(await req.json());
  } catch {
    return json({ error: "invalid request" }, 400, headers);
  }

  const visitor = userClient(authorization);
  let scope: z.infer<typeof personas>;
  try {
    scope = personas.parse(await rpc(visitor, "lab_personas", {}));
  } catch (e) {
    if (e instanceof RpcError) {
      const status = e.code === "MO010" ? 429 : e.code === "42501" ? 403 : 400;
      return json({ error: e.message, code: e.code }, status, headers);
    }
    return json({ error: "could not read your sandbox" }, 500, headers);
  }

  const persona = scope.personas.find((p) => p.principal_id === input.persona_id);
  const target = scope.tenants.find((t) => t.tenant_id === input.target_tenant_id);
  if (!persona || !target) return json({ error: "persona or business is not in your sandbox" }, 403, headers);
  if (persona.tenant_id === target.tenant_id) {
    return json({ error: "pick a business other than the persona's own" }, 400, headers);
  }

  const selected = PROBES.filter((p) => !input.probes || input.probes.includes(p.id));
  const results: ProbeOutcome[] = [];
  try {
    for (const p of selected) results.push(await runProbe(p, persona.principal_id, persona.tenant_id, target.tenant_id, visitor));
  } catch (e) {
    return json({ error: "probe connection failed", detail: dbError(e).message }, 502, headers);
  }

  return json({
    ran_at: new Date().toISOString(),
    persona: { principal_id: persona.principal_id, display_name: persona.display_name, tenant: persona.slug, name: persona.name },
    target: { tenant_id: target.tenant_id, slug: target.slug, name: target.name },
    results,
  }, 200, headers);
});

async function existingRows(visitor: ReturnType<typeof userClient>, table: string, tenantId: string): Promise<number | null> {
  const { count, error } = await visitor.from(table).select("*", { count: "exact", head: true }).eq("tenant_id", tenantId);
  return error ? null : count ?? 0;
}

async function runProbe(
  p: ProbeDefinition, personaId: string, ownTenant: string, targetTenant: string,
  visitor: ReturnType<typeof userClient>,
): Promise<ProbeOutcome> {
  const existing = await existingRows(visitor, p.table, targetTenant);

  if (p.kind === "read") {
    const raw = await asPersona(personaId, async (tx) => {
      const own = await attempt(tx, () => tx.unsafe(p.sql, [ownTenant]));
      const theirs = await attempt(tx, () => tx.unsafe(p.sql, [targetTenant]));
      return {
        own_rows: "ok" in own ? Number(own.ok[0]?.n ?? 0) : null,
        persona_rows: "ok" in theirs ? Number(theirs.ok[0]?.n ?? 0) : null,
        error: "error" in theirs ? theirs.error : null,
      };
    });
    return classifyRead(p, { existing, ...raw });
  }

  let params: unknown[] = [targetTenant];
  if (p.needsSlotCode) {
    const { data } = await visitor.from("slots").select("code").eq("tenant_id", targetTenant).eq("status", "open").limit(1);
    const code = data?.[0]?.code;
    if (!code) {
      return {
        probe: p.id, kind: p.kind, label: p.label, statement: p.display, existing, error: null,
        verdict: "inconclusive", layer: "None", explanation: "The other business has no open slot to try.",
      };
    }
    params = [targetTenant, code];
  }
  const raw = await asPersona(personaId, async (tx) => {
    const res = await attempt(tx, () => tx.unsafe(p.sql, params as string[]));
    if ("error" in res) return { rows_affected: null, error: res.error };
    const rows = res.ok as unknown as postgres.RowList<postgres.Row[]>;
    // A function call is a SELECT of one row: report what it returned, not a row count.
    const isCall = rows.command === "SELECT";
    return { rows_affected: isCall ? null : rows.count ?? 0, returned: isCall ? rows[0]?.result : undefined, error: null };
  });
  return classifyWrite(p, { existing, ...raw });
}
