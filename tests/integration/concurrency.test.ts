// The outbox linearization point under real concurrency: two connections, one holding the
// booking request lock, the other provably waiting on it. Both orders are tested.
import pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const DB_URL = process.env.DB_URL!;
const conns: pg.Client[] = [];

async function connect() {
  const c = new pg.Client({ connectionString: DB_URL });
  await c.connect();
  conns.push(c);
  return c;
}

let setup: pg.Client;
beforeAll(async () => {
  setup = await connect();
});
afterAll(async () => {
  await Promise.all(conns.map((c) => c.end()));
});

/** Creates a visitor sandbox and a queued (not yet claimed) offer message. */
async function queuedOffer() {
  const user = crypto.randomUUID();
  await setup.query(
    "insert into auth.users (id, aud, role, is_anonymous) values ($1, 'authenticated', 'authenticated', true)",
    [user],
  );
  await setup.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: user, role: "authenticated" })]);
  await setup.query("select public.provision_sandbox()");
  const routed = await setup.query(
    "select public.simulate_inbound($1::jsonb) as r",
    [JSON.stringify({ phone_number_id: "100000000000002", wamid: `wamid.c.${crypto.randomUUID()}`, from: "5511900003333", type: "text", text: "Book me" })],
  );
  const messageId = routed.rows[0].r.message_id;
  const prep = (await setup.query("select public.booking_prepare_turn($1) as p", [messageId])).rows[0].p;
  const code = prep.candidates[0].code;
  const applied = (
    await setup.query("select public.booking_apply_decision($1, 1, $2, 'simulated', null, $3::jsonb, $4::jsonb) as a", [
      messageId,
      prep.state_version,
      JSON.stringify(prep.candidates),
      JSON.stringify({ customer_intent: "other", intent: "propose_slot", slot_code: code }),
    ])
  ).rows[0].a;
  const slot = (await setup.query("select id from public.slots where tenant_id = $1 and code = $2", [prep.tenant_id, code])).rows[0].id;
  return { requestId: prep.request_id as string, slotId: slot as string, outboundId: applied.outbound.id as string };
}

async function waitUntilBlocked(blocked: pg.Client) {
  const pid = (blocked as unknown as { processID: number }).processID;
  for (let i = 0; i < 100; i++) {
    const r = await setup.query("select wait_event_type from pg_stat_activity where pid = $1", [pid]);
    if (r.rows[0]?.wait_event_type === "Lock") return;
    await new Promise((res) => setTimeout(res, 20));
  }
  throw new Error("second connection never waited on the lock");
}

describe("claim_outbound vs record_rejection", () => {
  it("claim commits first: the message counts as handed over, the rejection is flagged after_submission", async () => {
    const { requestId, slotId, outboundId } = await queuedOffer();
    const claimer = await connect();
    const rejecter = await connect();

    await claimer.query("begin");
    const claim = (await claimer.query("select public.claim_outbound($1) as c", [outboundId])).rows[0].c;
    const pending = rejecter.query("select public.record_rejection($1, $2) as r", [requestId, slotId]);
    await waitUntilBlocked(rejecter);
    await claimer.query("commit");
    const rejection = (await pending).rows[0].r;

    expect(claim.status).toBe("submitting");
    expect(rejection).toEqual({ recorded: true, after_submission: true });
    const out = await setup.query("select status from public.outbound_messages where id = $1", [outboundId]);
    expect(out.rows[0].status).toBe("submitting");
  });

  it("rejection commits first: the claim sees it and the message is never sent", async () => {
    const { requestId, slotId, outboundId } = await queuedOffer();
    const claimer = await connect();
    const rejecter = await connect();

    await rejecter.query("begin");
    await rejecter.query("select public.record_rejection($1, $2)", [requestId, slotId]);
    const pending = claimer.query("select public.claim_outbound($1) as c", [outboundId]);
    await waitUntilBlocked(claimer);
    await rejecter.query("commit");
    const claim = (await pending).rows[0].c;

    expect(claim.status).toBe("cancelled");
    const r = await setup.query(
      "select after_submission from public.booking_rejections where booking_request_id = $1 and slot_id = $2",
      [requestId, slotId],
    );
    expect(r.rows[0].after_submission).toBe(false);
  });
});
