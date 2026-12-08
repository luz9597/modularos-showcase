-- Demo sandboxes: provisioning, reset, purge, and history that only leaves with its sandbox.
begin;
select plan(9);

create function pg_temp.as_user(p_sub uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_sub, 'role', 'authenticated')::text, true);
$$;

insert into auth.users (id, aud, role, is_anonymous)
values ('eeeeeeee-0000-4000-8000-000000000005', 'authenticated', 'authenticated', true);
select pg_temp.as_user('eeeeeeee-0000-4000-8000-000000000005');

create temp table s as select public.provision_sandbox() as first, public.provision_sandbox() as second;
select is((select first ->> 'sandbox_id' from s), (select second ->> 'sandbox_id' from s),
  'provisioning is idempotent per visitor');
select is((select count(*)::int from public.tenants where sandbox_id = (select (first ->> 'sandbox_id')::uuid from s)), 3,
  'a sandbox holds the three synthetic businesses');
select is((select count(*)::int from public.memberships m join public.principals p on p.id = m.principal_id
           where p.sandbox_id = (select (first ->> 'sandbox_id')::uuid from s) and p.kind = 'persona'), 3,
  'each business has its own staff persona');

select public.simulate_inbound(jsonb_build_object('phone_number_id', '100000000000002', 'wamid', 'wamid.s1',
  'from', '5511977776666', 'type', 'text', 'text', 'hi'));

create temp table s2 as select public.reset_sandbox() as fresh;
select isnt((select fresh ->> 'sandbox_id' from s2), (select first ->> 'sandbox_id' from s),
  'reset builds a new sandbox');
select is((select count(*)::int from public.sandboxes where id = (select (first ->> 'sandbox_id')::uuid from s)), 0,
  'and the old one is gone, append-only history included');

update public.sandboxes set expires_at = now() - interval '1 minute'
where id = (select (fresh ->> 'sandbox_id')::uuid from s2);
select cmp_ok(app.purge_expired_sandboxes(), '>=', 1, 'expired sandboxes are purged');
select is((select count(*)::int from public.tenants where sandbox_id = (select (fresh ->> 'sandbox_id')::uuid from s2)), 0,
  'with everything in them');
select isnt((select id from public.sandboxes where kind = 'reference'), null, 'the reference sandbox is never purged');

select set_config('request.jwt.claims', '{"role":"anon"}', true);
select throws_ok($$ select public.provision_sandbox() $$, '42501', null, 'provisioning needs a signed-in user');

select * from finish();
rollback;
