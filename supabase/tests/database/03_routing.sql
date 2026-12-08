-- Inbound routing: destination from phone_number_id only, no default tenant, dedup.
begin;
select plan(12);

create function pg_temp.msg(p_phone text, p_wamid text) returns jsonb language sql as $$
  select jsonb_build_object('phone_number_id', p_phone, 'wamid', p_wamid, 'from', '5511988887777',
    'profile_name', 'Router Test', 'type', 'text', 'text', 'hello');
$$;

select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;

select is(public.ingest_provider_message(pg_temp.msg('100000000000003', 'wamid.r1')) ->> 'decision', 'routed',
  'a registered phone_number_id is routed');
select is(
  (select t.slug from public.messages m join public.tenants t on t.id = m.tenant_id
   where m.provider_message_id = 'wamid.r1'), 'meridian',
  'to the business that owns that number');

create temp table before_counts as select count(*) as n from public.messages;
select is(public.ingest_provider_message(pg_temp.msg('100000000000999', 'wamid.r2')) ->> 'decision',
  'rejected_unknown_destination', 'an unknown phone_number_id is refused');
select is((select count(*) from public.messages), (select n from before_counts),
  'and no business receives the message (no default tenant)');
select is(
  (select tenant_id from public.routing_events where provider_message_id = 'wamid.r2'), null,
  'the refusal is logged without a tenant');

select is(public.ingest_provider_message(pg_temp.msg('100000000000003', 'wamid.r1')) ->> 'decision', 'duplicate',
  'a provider retry with the same message id is recognised');
select is((select count(*)::int from public.messages where provider_message_id = 'wamid.r1'), 1,
  'and stored once');

select is(public.ingest_provider_message('{"phone_number_id": "100000000000003", "type": "text"}') ->> 'decision',
  'rejected_invalid_payload', 'a payload without message id or sender is refused');

select lives_ok($$ select public.record_provider_rejection('rejected_signature', '{"reason": "bad hmac"}') $$,
  'signature failures are recorded');
reset role;
create temp table flood (before_n int, after_n int);
do $$
declare n0 int;
begin
  delete from private.rate_limits where key = 'provider-rejections';
  select count(*) into n0 from public.routing_events where decision = 'rejected_signature';
  for i in 1..100 loop
    perform public.record_provider_rejection('rejected_signature', '{}');
  end loop;
  insert into flood select n0, count(*) from public.routing_events where decision = 'rejected_signature';
end $$;
select is((select after_n - before_n from flood), 60, 'a flood of 100 bad signatures records only 60 in a minute');
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
reset role;

select set_config('request.jwt.claims', '{"sub": "dddddddd-0000-4000-8000-000000000004", "role": "authenticated"}', true);
set local role authenticated;
select throws_ok($$ select public.ingest_provider_message('{}') $$, '42501', null,
  'a signed-in visitor cannot call the provider ingestion path');
select throws_ok(
  $$ select public.simulate_inbound(jsonb_build_object('phone_number_id', '100000000000003', 'wamid', 'w', 'from', '5511988887777', 'type', 'text')) $$,
  '42501', null, 'the simulator refuses a user without a sandbox');
reset role;

select * from finish();
rollback;
