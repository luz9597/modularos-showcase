-- Tenant and visitor isolation, read and write, including privileged paths.
begin;
select plan(19);

create function pg_temp.as_user(p_sub uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_sub, 'role', 'authenticated')::text, true);
$$;

create function pg_temp.new_visitor(p_id uuid) returns uuid language plpgsql as $$
begin
  insert into auth.users (id, aud, role, is_anonymous) values (p_id, 'authenticated', 'authenticated', true);
  perform pg_temp.as_user(p_id);
  return (public.provision_sandbox() ->> 'sandbox_id')::uuid;
end $$;

-- Drives a full booking flow in a visitor's Forma copy so every booking table has rows.
create function pg_temp.populate(p_user uuid, p_prefix text) returns uuid language plpgsql as $$
declare
  r jsonb; p jsonb; a jsonb; mid uuid; oid uuid; rej text; acc text; tenant uuid;
begin
  perform pg_temp.as_user(p_user);
  r := public.simulate_inbound(jsonb_build_object('phone_number_id', '100000000000002', 'wamid', p_prefix || '.1',
         'from', '5511999990000', 'type', 'text', 'text', 'I would like a session'));
  mid := (r ->> 'message_id')::uuid; tenant := (r ->> 'tenant_id')::uuid;
  p := public.booking_prepare_turn(mid);
  a := public.booking_apply_decision(mid, 1, (p ->> 'state_version')::int, 'simulated', null, p -> 'candidates',
         jsonb_build_object('customer_intent', 'other', 'intent', 'propose_slot', 'slot_code', p -> 'candidates' -> 0 ->> 'code'));
  oid := (a -> 'outbound' ->> 'id')::uuid; rej := a -> 'outbound' -> 'buttons' -> 1 ->> 'id';
  perform public.claim_outbound(oid); perform public.mark_outbound_submitted(oid, p_prefix || '.out1');
  r := public.simulate_inbound(jsonb_build_object('phone_number_id', '100000000000002', 'wamid', p_prefix || '.2',
         'from', '5511999990000', 'type', 'button_reply', 'reply_id', rej, 'reply_title', 'Another time'));
  mid := (r ->> 'message_id')::uuid;
  p := public.booking_prepare_turn(mid);
  a := public.booking_apply_decision(mid, 1, (p ->> 'state_version')::int, 'simulated', null, p -> 'candidates',
         jsonb_build_object('customer_intent', 'other', 'intent', 'propose_slot', 'slot_code', p -> 'candidates' -> 0 ->> 'code'));
  oid := (a -> 'outbound' ->> 'id')::uuid; acc := a -> 'outbound' -> 'buttons' -> 0 ->> 'id';
  perform public.claim_outbound(oid); perform public.mark_outbound_submitted(oid, p_prefix || '.out2');
  r := public.simulate_inbound(jsonb_build_object('phone_number_id', '100000000000002', 'wamid', p_prefix || '.3',
         'from', '5511999990000', 'type', 'button_reply', 'reply_id', acc, 'reply_title', 'Confirm'));
  perform public.booking_prepare_turn((r ->> 'message_id')::uuid);
  return tenant;
end $$;

-- Rows of the given tenants visible to the current role, per tenant table. Runs as the caller.
create function pg_temp.visible_rows(p_tenants uuid[]) returns table (tbl text, n bigint) language plpgsql as $$
declare t text;
begin
  foreach t in array array['tenants:id', 'tenant_capabilities:tenant_id', 'memberships:tenant_id',
    'channels:tenant_id', 'contacts:tenant_id', 'conversations:tenant_id', 'messages:tenant_id',
    'slots:tenant_id', 'booking_requests:tenant_id', 'booking_rejections:tenant_id', 'booking_offers:tenant_id',
    'outbound_messages:tenant_id', 'appointments:tenant_id', 'booking_turns:tenant_id', 'ai_decisions:tenant_id',
    'audit_events:tenant_id', 'routing_events:tenant_id', 'candidates:tenant_id', 'questions:tenant_id',
    'question_versions:tenant_id', 'interview_templates:tenant_id', 'template_items:tenant_id',
    'interviews:tenant_id', 'interview_questions:tenant_id', 'interview_answers:tenant_id',
    'packages:tenant_id', 'galleries:tenant_id', 'gallery_photos:tenant_id'] loop
    return query execute format('select %L::text, count(*) from public.%I where %I = any ($1)',
      split_part(t, ':', 1), split_part(t, ':', 1), split_part(t, ':', 2)) using p_tenants;
  end loop;
end $$;

create temp table ids (k text primary key, v uuid);
grant select on ids to authenticated, service_role;

insert into ids values
  ('user_a', 'aaaaaaaa-0000-4000-8000-000000000001'),
  ('user_b', 'bbbbbbbb-0000-4000-8000-000000000002');
insert into ids select 'sb_a', pg_temp.new_visitor(v) from ids where k = 'user_a';
insert into ids select 'sb_b', pg_temp.new_visitor(v) from ids where k = 'user_b';
insert into ids select 'forma_a', pg_temp.populate(v, 'wamid.a') from ids where k = 'user_a';
insert into ids select 'forma_b', pg_temp.populate(v, 'wamid.b') from ids where k = 'user_b';
insert into ids select 'meridian_a', t.id from public.tenants t
  where t.sandbox_id = (select v from ids where k = 'sb_a') and t.slug = 'meridian';
insert into ids select 'aurora_a', t.id from public.tenants t
  where t.sandbox_id = (select v from ids where k = 'sb_a') and t.slug = 'aurora';
insert into ids select 'persona_aurora_a', m.principal_id from public.memberships m
  join public.principals p on p.id = m.principal_id
  where m.tenant_id = (select v from ids where k = 'aurora_a') and p.kind = 'persona';
insert into ids select 'persona_forma_a', m.principal_id from public.memberships m
  join public.principals p on p.id = m.principal_id
  where m.tenant_id = (select v from ids where k = 'forma_a') and p.kind = 'persona';

create temp table tenants_b as
  select t.id from public.tenants t where t.sandbox_id = (select v from ids where k = 'sb_b');
grant select on tenants_b to authenticated, service_role;

-- Ground truth: the probes below are only meaningful if the data exists.
select is_empty(
  $$ select tbl from pg_temp.visible_rows(array(select id from tenants_b)) where n = 0 $$,
  'control: sandbox B has rows in every tenant table');
select is_empty(
  $$ select tbl from pg_temp.visible_rows(array[(select v from ids where k = 'forma_a'), (select v from ids where k = 'meridian_a')])
     where n = 0 $$,
  'control: Forma and Meridian in sandbox A together have rows in every tenant table');

-- Visitor A against sandbox B.
select pg_temp.as_user((select v from ids where k = 'user_a'));
set local role authenticated;

select is_empty(
  $$ select tbl, n from pg_temp.visible_rows(array(select id from tenants_b)) where n > 0 $$,
  'visitor A sees zero rows of sandbox B in every tenant table');
select is((select count(*)::int from public.tenants), 3, 'visitor A sees exactly its own three businesses');
select is((select count(*)::int from public.sandboxes), 1, 'visitor A sees only its own sandbox');
select is_empty(
  $$ select 1 from public.principals where sandbox_id <> (select v from ids where k = 'sb_a') $$,
  'visitor A sees no principals of other sandboxes');
select is_empty(
  $$ select 1 from public.routing_events where sandbox_id is distinct from (select v from ids where k = 'sb_a') $$,
  'visitor A sees only routing decisions of its own sandbox');

select throws_ok(
  $$ insert into public.slots (tenant_id, code, starts_at, ends_at, resource_label)
     values ((select id from tenants_b limit 1), 'S-AAAAA', now() + interval '1 day', now() + interval '25 hours', 'x') $$,
  '42501', null, 'visitor A cannot insert into sandbox B');
select throws_ok(
  $$ update public.slots set status = 'withdrawn' where tenant_id in (select id from tenants_b) $$,
  '42501', null, 'visitor A cannot update sandbox B rows');
select throws_ok(
  $$ select public.withdraw_slot((select v from ids where k = 'forma_b'), 'S-AAAAA') $$,
  '42501', null, 'visitor A cannot use a privileged function on sandbox B');

select is(
  (select (public.simulate_inbound(jsonb_build_object('phone_number_id', '100000000000002', 'wamid', 'wamid.x.1',
     'from', '5511999990001', 'type', 'text', 'text', 'hi')) ->> 'tenant_id')::uuid),
  (select v from ids where k = 'forma_a'),
  'the simulator routes a shared phone_number_id into the caller''s own sandbox only');

reset role;

-- Business isolation inside one sandbox: the Aurora persona against Forma.
select pg_temp.as_user((select v from ids where k = 'persona_aurora_a'));
set local role authenticated;
select is_empty(
  $$ select tbl, n from pg_temp.visible_rows(array[(select v from ids where k = 'forma_a'), (select v from ids where k = 'meridian_a')])
     where n > 0 $$,
  'Aurora staff see zero Forma or Meridian rows in every tenant table');
select is((select count(*)::int from public.tenants), 1, 'Aurora staff see only Aurora');
select is_empty($$ select 1 from public.routing_events where tenant_id is null $$,
  'staff of one business do not see sandbox-level routing refusals');
select is((select count(*)::int from public.principals), 2,
  'Aurora staff see only principals who share Aurora with them (themselves and the owner)');
reset role;

select pg_temp.as_user((select v from ids where k = 'persona_forma_a'));
set local role authenticated;
select cmp_ok((select count(*)::int from public.booking_rejections), '>', 0,
  'positive control: Forma staff do see Forma booking history');
reset role;

-- Privileged path: the service role bypasses RLS, but composite keys still bind it.
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select throws_ok(
  $$ insert into public.conversations (tenant_id, contact_id, channel_id)
     select (select v from ids where k = 'forma_a'), c.id, ch.id
     from public.contacts c, public.channels ch
     where c.tenant_id = (select v from ids where k = 'forma_b') and ch.tenant_id = (select v from ids where k = 'forma_a')
     limit 1 $$,
  '23503', null, 'service role cannot link a conversation to another tenant''s contact');
select throws_ok(
  $$ insert into public.booking_rejections (booking_request_id, slot_id, tenant_id, via)
     select r.id, s.id, r.tenant_id, 'staff'
     from public.booking_requests r, public.slots s
     where r.tenant_id = (select v from ids where k = 'forma_a') and s.tenant_id = (select v from ids where k = 'forma_b')
     limit 1 $$,
  '23503', null, 'service role cannot reject another tenant''s slot');
select throws_ok(
  $$ insert into public.memberships (tenant_id, principal_id, sandbox_id, role)
     values ((select v from ids where k = 'forma_b'), (select v from ids where k = 'user_a'),
             (select v from ids where k = 'sb_a'), 'owner') $$,
  '23503', null, 'service role cannot make a visitor a member of another sandbox''s business');
reset role;

select * from finish();
rollback;
