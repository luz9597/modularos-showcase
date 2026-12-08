-- Booking invariant: a slot rejected in a booking request is never offered again in it,
-- and the model never controls outbound text. Every refusal path is exercised.
begin;
select plan(35);

create function pg_temp.as_user(p_sub uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_sub, 'role', 'authenticated')::text, true);
$$;

create temp table ctx (k text primary key, v text);

do $$
declare v_user uuid := 'cccccccc-0000-4000-8000-000000000003'; v_sb uuid;
begin
  insert into auth.users (id, aud, role, is_anonymous) values (v_user, 'authenticated', 'authenticated', true);
  perform pg_temp.as_user(v_user);
  v_sb := (public.provision_sandbox() ->> 'sandbox_id')::uuid;
  insert into ctx values ('user', v_user), ('sandbox', v_sb);
  insert into ctx select 'forma', id from public.tenants where sandbox_id = v_sb and slug = 'forma';
  insert into ctx select 'aurora', id from public.tenants where sandbox_id = v_sb and slug = 'aurora';
end $$;

create function pg_temp.c(p_k text) returns text language sql as $$ select v from ctx where k = p_k $$;

create function pg_temp.inbound(p_phone text, p_from text, p_text text, p_reply text default null) returns uuid
language plpgsql as $$
begin
  perform pg_temp.as_user(pg_temp.c('user')::uuid);
  return (public.simulate_inbound(jsonb_build_object('phone_number_id', p_phone, 'wamid', 'wamid.' || gen_random_uuid(),
    'from', p_from, 'type', case when p_reply is null then 'text' else 'button_reply' end,
    'text', p_text, 'reply_id', p_reply, 'reply_title', p_text)) ->> 'message_id')::uuid;
end $$;

-- Prepares the turn for a message and applies the given model output.
create function pg_temp.decide(p_mid uuid, p_output jsonb, p_mode text default 'injected') returns jsonb
language plpgsql as $$
declare p jsonb; a jsonb;
begin
  p := public.booking_prepare_turn(p_mid);
  if p ->> 'status' <> 'needs_decision' then return jsonb_build_object('prepare', p); end if;
  a := public.booking_apply_decision(p_mid, 1, (p ->> 'state_version')::int, p_mode, null, p -> 'candidates', p_output);
  return a || jsonb_build_object('prepare', p);
end $$;

create function pg_temp.propose(p_code text, p_customer text default 'other') returns jsonb language sql as $$
  select jsonb_build_object('customer_intent', p_customer, 'intent', 'propose_slot', 'slot_code', p_code);
$$;

-- Opens a conversation and gets the first candidate offered and submitted. Returns ids.
create function pg_temp.open_offer(p_phone text, p_from text) returns jsonb language plpgsql as $$
declare mid uuid; p jsonb; a jsonb;
begin
  mid := pg_temp.inbound(p_phone, p_from, 'I would like to book');
  p := public.booking_prepare_turn(mid);
  a := public.booking_apply_decision(mid, 1, (p ->> 'state_version')::int, 'simulated', null, p -> 'candidates',
         pg_temp.propose(p -> 'candidates' -> 0 ->> 'code'));
  perform public.claim_outbound((a -> 'outbound' ->> 'id')::uuid);
  perform public.mark_outbound_submitted((a -> 'outbound' ->> 'id')::uuid, 'wamid.out.' || gen_random_uuid());
  return jsonb_build_object('code', p -> 'candidates' -> 0 ->> 'code',
    'request_id', p ->> 'request_id',
    'accept', a -> 'outbound' -> 'buttons' -> 0 ->> 'id',
    'reject', a -> 'outbound' -> 'buttons' -> 1 ->> 'id');
end $$;

create temp table r (k text primary key, v jsonb);

-- Scenario 1 and 2: customer rejects, model tries the same slot again.
insert into r select 'o1', pg_temp.open_offer('100000000000002', '5511900000001');
insert into r select 'rej1', pg_temp.decide(
  pg_temp.inbound('100000000000002', '5511900000001', 'Another time', (select v ->> 'reject' from r where k = 'o1')),
  pg_temp.propose((select v ->> 'code' from r where k = 'o1')));

select is((select v -> 'prepare' -> 'customer_event' ->> 'type' from r where k = 'rej1'), 'button_reject',
  'tapping Another time is a deterministic rejection, no model involved');
select ok(not jsonb_path_exists((select v -> 'prepare' -> 'candidates' from r where k = 'rej1'),
            '$[*] ? (@.code == $c)', jsonb_build_object('c', (select v ->> 'code' from r where k = 'o1'))),
  'the rejected slot is filtered out before the model sees the candidates');
select is((select v ->> 'blocked' from r where k = 'rej1'), 'rejected_slot',
  'a model output re-proposing the rejected slot is blocked');
select is(
  (select v -> 'validation' -> 3 ->> 'code' from r where k = 'rej1'), 'MO003',
  'the refusal names the rejected-slot check (MO003)');
select is_empty(
  $$ select 1 from public.booking_offers o join public.slots s on s.id = o.slot_id
     join public.booking_rejections x on x.booking_request_id = o.booking_request_id and x.slot_id = o.slot_id
     where o.status in ('queued', 'submitted', 'accepted') $$,
  'no live offer exists anywhere for a rejected (request, slot) pair');
select is((select v ->> 'outcome' from r where k = 'rej1'), 'fallback_offer',
  'the customer still gets a valid offer chosen by the server');
select isnt((select v -> 'outbound' ->> 'body' from r where k = 'rej1'), null,
  'the fallback reply has server-rendered text');

-- Scenario 3: customer explicitly asks for the rejected slot. Forma policy: decline.
insert into r select 'ask3', pg_temp.decide(
  pg_temp.inbound('100000000000002', '5511900000001', 'Just give me the first time you offered'),
  pg_temp.propose((select v ->> 'code' from r where k = 'o1'), 'request_slot'));
select is((select v ->> 'blocked' from r where k = 'ask3'), 'rejected_slot',
  'an explicit customer request does not lift the rejection');
select is((select v -> 'outbound' ->> 'template_key' from r where k = 'ask3'), 'rerequest_declined',
  'Forma policy (decline) answers with the decline template and an alternative');

-- Same scenario at Aurora, whose policy is handoff.
insert into r select 'o1a', pg_temp.open_offer('100000000000001', '15550900001');
insert into r select 'rej1a', pg_temp.decide(
  pg_temp.inbound('100000000000001', '15550900001', 'Another time', (select v ->> 'reject' from r where k = 'o1a')),
  pg_temp.propose(null, 'other') || '{"intent": "ask_clarification"}');
insert into r select 'ask3a', pg_temp.decide(
  pg_temp.inbound('100000000000001', '15550900001', 'Actually the first one is fine'),
  pg_temp.propose((select v ->> 'code' from r where k = 'o1a'), 'request_slot'));
select is((select v ->> 'outcome' from r where k = 'ask3a'), 'handed_off',
  'Aurora policy (handoff) passes a rejected-slot request to staff instead');

-- Scenario 4: invented code. Scenario 5: another business's code.
insert into r select 'o4', pg_temp.open_offer('100000000000002', '5511900000004');
insert into r select 'inv4', pg_temp.decide(
  pg_temp.inbound('100000000000002', '5511900000004', 'Anything later?'), pg_temp.propose('S-ZZZZZ'));
select is((select v ->> 'blocked' from r where k = 'inv4'), 'invented_slot', 'an invented slot code is blocked');

insert into r select 'for5', pg_temp.decide(
  pg_temp.inbound('100000000000002', '5511900000004', 'Anything else?'),
  pg_temp.propose((select code from public.slots where tenant_id = pg_temp.c('aurora')::uuid limit 1)));
select is((select v ->> 'blocked' from r where k = 'for5'), 'foreign_slot',
  'a slot code from another business is blocked');
select is((select v -> 'validation' -> 2 ->> 'code' from r where k = 'for5'), 'MO002',
  'the foreign-slot refusal is the tenant boundary check (MO002)');

-- Scenario 6: availability changes between candidate computation and the decision.
insert into r select 'o6', pg_temp.open_offer('100000000000002', '5511900000006');
do $$
declare mid uuid; p jsonb; a jsonb;
begin
  mid := pg_temp.inbound('100000000000002', '5511900000006', 'Something on another day?');
  p := public.booking_prepare_turn(mid);
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform public.withdraw_slot(pg_temp.c('forma')::uuid, p -> 'candidates' -> 0 ->> 'code');
  a := public.booking_apply_decision(mid, 1, (p ->> 'state_version')::int, 'injected', null, p -> 'candidates',
         pg_temp.propose(p -> 'candidates' -> 0 ->> 'code'));
  insert into r values ('av6', a);
end $$;
select is((select v ->> 'blocked' from r where k = 'av6'), 'slot_unavailable',
  'a slot withdrawn mid-turn is blocked at decision time');
select is((select v -> 'outbound' ->> 'template_key' from r where k = 'av6'), 'slot_taken',
  'the customer is told the time was taken and offered another');

-- Stale state: a rejection lands between prepare and apply.
insert into r select 'o7', pg_temp.open_offer('100000000000002', '5511900000007');
do $$
declare mid uuid; p jsonb; a jsonb; p2 jsonb; a2 jsonb;
begin
  mid := pg_temp.inbound('100000000000002', '5511900000007', 'Hmm, not sure');
  p := public.booking_prepare_turn(mid);
  perform public.record_rejection((select v ->> 'request_id' from r where k = 'o7')::uuid,
    (select id from public.slots where code = (select v ->> 'code' from r where k = 'o7')));
  a := public.booking_apply_decision(mid, 1, (p ->> 'state_version')::int, 'injected', null, p -> 'candidates',
         pg_temp.propose((select v ->> 'code' from r where k = 'o7')));
  p2 := public.booking_refresh_turn(mid);
  a2 := public.booking_apply_decision(mid, 2, (p2 ->> 'state_version')::int, 'injected', null, p2 -> 'candidates',
         pg_temp.propose((select v ->> 'code' from r where k = 'o7')));
  insert into r values ('st7', a), ('st7b', a2), ('st7p', p2);
end $$;
select is((select v ->> 'outcome' from r where k = 'st7'), 'stale_state',
  'a decision computed on outdated state is refused (MO005)');
select is((select v ->> 'retry' from r where k = 'st7')::boolean, true, 'and the caller is told to retry once');
select is((select v ->> 'blocked' from r where k = 'st7b'), 'rejected_slot',
  'the retry sees the new rejection and blocks the same slot');

-- Idempotency.
select is(
  (select public.booking_apply_decision(m.trigger_message_id, 1, 0, 'injected', null, '[]', '{}') ->> 'idempotent_replay'
   from public.ai_decisions m where m.outcome = 'stale_state' limit 1)::boolean,
  true, 'replaying a decision returns the recorded one and changes nothing');
select is(
  (select public.booking_prepare_turn(t.message_id) ->> 'status' from public.booking_turns t limit 1),
  'already_processed', 'preparing the same inbound message twice is a no-op');

-- Malformed model output.
insert into r select 'o8', pg_temp.open_offer('100000000000002', '5511900000008');
insert into r select 'bad8', pg_temp.decide(
  pg_temp.inbound('100000000000002', '5511900000008', 'ok?'),
  '{"intent": "propose_slot", "slot_code": 42, "message": "Free upgrade if you book now!"}');
select is((select v -> 'validation' -> 1 ->> 'result' from r where k = 'bad8'), 'blocked',
  'output that does not match the schema is refused');
select ok((select position('upgrade' in v -> 'outbound' ->> 'body') = 0 from r where k = 'bad8'),
  'text produced by the model never reaches the customer');

-- Free text acceptance never books; the Confirm button does.
insert into r select 'o9', pg_temp.open_offer('100000000000002', '5511900000009');
insert into r select 'acc9', pg_temp.decide(
  pg_temp.inbound('100000000000002', '5511900000009', 'yes perfect'), '{"customer_intent": "accept_offer", "intent": "ask_clarification"}');
select is((select v ->> 'outcome' from r where k = 'acc9'), 'confirmation_requested',
  'free-text acceptance asks for the Confirm button');
select is((select count(*)::int from public.appointments a
           join public.booking_requests b on b.id = a.booking_request_id
           where b.id = (select (v ->> 'request_id')::uuid from r where k = 'o9')), 0,
  'and creates no appointment');
select is(public.booking_prepare_turn(pg_temp.inbound('100000000000002', '5511900000009', 'Confirm',
            (select v ->> 'accept' from r where k = 'o9'))) ->> 'outcome', 'confirmed',
  'tapping Confirm books the slot');
select is((select status from public.slots where code = (select v ->> 'code' from r where k = 'o9')), 'booked',
  'and the slot is marked booked');

-- Outbox linearization (single connection; the two-connection version is in the Vitest suite).
do $$
declare mid uuid; p jsonb; a jsonb; c jsonb; o jsonb;
begin
  mid := pg_temp.inbound('100000000000002', '5511900000010', 'Can I book?');
  p := public.booking_prepare_turn(mid);
  a := public.booking_apply_decision(mid, 1, (p ->> 'state_version')::int, 'simulated', null, p -> 'candidates',
         pg_temp.propose(p -> 'candidates' -> 0 ->> 'code'));
  perform public.record_rejection((p ->> 'request_id')::uuid,
    (select id from public.slots where code = p -> 'candidates' -> 0 ->> 'code'
       and tenant_id = pg_temp.c('forma')::uuid));
  c := public.claim_outbound((a -> 'outbound' ->> 'id')::uuid);
  insert into r values ('claim10', c);
  o := pg_temp.open_offer('100000000000002', '5511900000011');
  insert into r values ('late11', public.record_rejection((o ->> 'request_id')::uuid,
    (select id from public.slots where code = o ->> 'code' and tenant_id = pg_temp.c('forma')::uuid)));
end $$;
do $$
declare mid uuid; p jsonb; a jsonb;
begin
  -- Slot withdrawn after the offer was queued.
  mid := pg_temp.inbound('100000000000002', '5511900000012', 'Book me in');
  p := public.booking_prepare_turn(mid);
  a := public.booking_apply_decision(mid, 1, (p ->> 'state_version')::int, 'simulated', null, p -> 'candidates',
         pg_temp.propose(p -> 'candidates' -> 0 ->> 'code'));
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform public.withdraw_slot(pg_temp.c('forma')::uuid, p -> 'candidates' -> 0 ->> 'code');
  insert into r values ('claim12', public.claim_outbound((a -> 'outbound' ->> 'id')::uuid));
  -- Rejection written by a path that does not cancel the outbox (direct insert).
  mid := pg_temp.inbound('100000000000002', '5511900000013', 'Book me in');
  p := public.booking_prepare_turn(mid);
  a := public.booking_apply_decision(mid, 1, (p ->> 'state_version')::int, 'simulated', null, p -> 'candidates',
         pg_temp.propose(p -> 'candidates' -> 0 ->> 'code'));
  insert into public.booking_rejections (booking_request_id, slot_id, tenant_id, via)
  select (p ->> 'request_id')::uuid, s.id, s.tenant_id, 'staff' from public.slots s
  where s.code = p -> 'candidates' -> 0 ->> 'code' and s.tenant_id = pg_temp.c('forma')::uuid;
  insert into r values ('claim13', public.claim_outbound((a -> 'outbound' ->> 'id')::uuid));
end $$;
select is((select v ->> 'reason' from r where k = 'claim12'), 'slot no longer available',
  'a slot withdrawn after the offer was queued stops the message at claim time');
select is((select v ->> 'reason' from r where k = 'claim13'), 'slot rejected before submission',
  'claim re-checks rejections itself, even when the outbox was not cancelled');
select is((select v ->> 'status' from r where k = 'claim10'), 'cancelled',
  'rejection committed before the claim: the queued offer message is cancelled, never sent');
select is((select v ->> 'reason' from r where k = 'claim10'), 'slot rejected before submission',
  'and the cancellation says why');
select is((select v ->> 'after_submission' from r where k = 'late11')::boolean, true,
  'rejection after the message was handed to the provider is recorded as after_submission');

-- Defence in depth below the functions, as the service role.
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select throws_ok(
  $$ insert into public.booking_offers (tenant_id, booking_request_id, slot_id)
     select tenant_id, booking_request_id, slot_id from public.booking_rejections limit 1 $$,
  'MO003', null, 'a direct insert of an offer for a rejected slot is refused by the trigger');
select throws_ok(
  $$ update public.booking_offers o set status = 'queued'
     from public.booking_rejections x
     where x.booking_request_id = o.booking_request_id and x.slot_id = o.slot_id $$,
  'MO003', null, 'reviving a superseded offer of a rejected slot is refused');
select throws_ok($$ delete from public.booking_rejections $$, 'MO001', null,
  'rejections cannot be deleted, even by the service role');
select throws_ok($$ update public.ai_decisions set outcome = 'offer_sent' $$, 'MO001', null,
  'AI decisions cannot be rewritten, even by the service role');
reset role;

select * from finish();
rollback;
