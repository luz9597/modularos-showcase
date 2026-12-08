-- Onboarding by configuration: a new business through the same path as the seeded ones,
-- routed by its own number, without changing any existing business.
begin;
select plan(16);

create function pg_temp.as_user(p_sub uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_sub, 'role', 'authenticated')::text, true);
$$;

create function pg_temp.def(p_slug text, p_phone text) returns jsonb language sql as $$
  select jsonb_build_object(
    'slug', p_slug, 'name', 'Harbor Dental', 'industry', 'Dental clinic', 'timezone', 'Europe/Dublin',
    'brand', jsonb_build_object('color', '#2F6F73', 'initials', 'HD'),
    'phone_number_id', p_phone, 'display_phone', '+1 555 0199',
    'capabilities', jsonb_build_object(
      'messaging', jsonb_build_object('greeting', 'Harbor Dental'),
      'booking', jsonb_build_object('resource', 'Hygiene chair', 'local_times', jsonb_build_array('08:30', '12:00'),
                                    'templates', jsonb_build_object('offer', 'We can see you on {time}. Shall we hold it?'),
                                    'sneaky', 'ignored')),
    'contacts', jsonb_build_array(jsonb_build_array('15550000000', 'Injected', 'Injected contact')));
$$;

create temp table c (k text primary key, v uuid);
grant select on c to authenticated;

do $$
declare v_user uuid := 'ffffffff-0000-4000-8000-000000000009'; v_other uuid := 'ffffffff-0000-4000-8000-00000000000a';
begin
  insert into auth.users (id, aud, role, is_anonymous) values (v_user, 'authenticated', 'authenticated', true),
    (v_other, 'authenticated', 'authenticated', true);
  perform pg_temp.as_user(v_other);
  perform public.provision_sandbox();
  perform pg_temp.as_user(v_user);
  perform public.provision_sandbox();
  insert into c values ('user', v_user), ('other', v_other);
end $$;

-- Another visitor's rows, read before switching to the visitor's role.
create temp table other_before as
  select t.id, encode(extensions.digest(t::text, 'sha256'), 'hex') as row_hash
  from public.tenants t join public.sandboxes s on s.id = t.sandbox_id
  where s.owner_user_id = (select v from c where k = 'other');

-- From here on: the visitor's own session, so RLS applies to every read.
select pg_temp.as_user((select v from c where k = 'user'));
set local role authenticated;
create temp table before_hashes as select slug, config_hash from public.tenant_config_hashes();

select is((select count(*)::int from before_hashes), 3, 'the visitor sees the fingerprints of their three businesses');

select lives_ok($$ select public.onboard_tenant(pg_temp.def('harbor', '100000000000077')) $$,
  'a fourth business is added from a definition');

select is((select array_agg(capability_key::text order by capability_key) from public.tenant_capabilities tc
           join public.tenants t on t.id = tc.tenant_id where t.slug = 'harbor'),
  array['booking', 'messaging'], 'it has exactly the two capabilities in its definition');

select ok(not exists (select 1 from public.tenant_capabilities tc join public.tenants t on t.id = tc.tenant_id
                      where t.slug = 'harbor' and tc.config ? 'sneaky'),
  'unknown config keys are dropped, not stored');
select is((select count(*)::int from public.contacts ct join public.tenants t on t.id = ct.tenant_id where t.slug = 'harbor'), 0,
  'contacts are never taken from the caller''s definition');
select is((select count(*)::int from public.slots s join public.tenants t on t.id = s.tenant_id where t.slug = 'harbor'), 20,
  'slots come from its own local times: two a day over ten weekdays');
select is((select m.role from public.memberships m join public.tenants t on t.id = m.tenant_id
           where t.slug = 'harbor' and m.principal_id = (select v from c where k = 'user')), 'owner',
  'the visitor owns the new business');

select results_eq($$ select slug, config_hash from public.tenant_config_hashes() where slug <> 'harbor' order by slug $$,
  $$ select slug, config_hash from before_hashes order by slug $$,
  'the three existing businesses have the same configuration fingerprint as before');

select is(public.simulate_inbound(jsonb_build_object('phone_number_id', '100000000000077', 'wamid', 'wamid.onb.1',
            'from', '5511977776666', 'type', 'text', 'text', 'hello')) ->> 'tenant_id',
  (select t.id::text from public.tenants t where t.slug = 'harbor'),
  'a message to the new number is routed to the new business');

select throws_ok($$ select public.onboard_tenant(pg_temp.def('harbor-two', '100000000000077')) $$,
  '23505', null, 'a number already used in the sandbox is refused');
select throws_ok($$ select public.onboard_tenant(pg_temp.def('Bad Slug', '100000000000078')) $$,
  '23514', null, 'an invalid slug is refused by the table check');
select throws_ok($$ select public.onboard_tenant(jsonb_set(pg_temp.def('harbor-x', '100000000000079'),
                     '{capabilities,payroll}', '{}')) $$,
  '22023', null, 'an unknown capability is refused');
select throws_ok($$ select public.onboard_tenant(jsonb_set(pg_temp.def('harbor-y', '100000000000080'),
                     '{capabilities,booking,local_times}', '["25:00"]')) $$,
  '22023', null, 'an invalid local time is refused');

select lives_ok($$ select public.onboard_tenant(pg_temp.def('harbor-b', '100000000000081'));
                   select public.onboard_tenant(pg_temp.def('harbor-c', '100000000000082')) $$,
  'up to three businesses can be added');
select throws_ok($$ select public.onboard_tenant(pg_temp.def('harbor-d', '100000000000083')) $$,
  'MO010', null, 'a fourth added business is refused');

reset role;
select results_eq($$ select t.id, encode(extensions.digest(t::text, 'sha256'), 'hex') from public.tenants t
                     join public.sandboxes s on s.id = t.sandbox_id
                     where s.owner_user_id = (select v from c where k = 'other') order by 1 $$,
  $$ select id, row_hash from other_before order by 1 $$,
  'another visitor''s businesses are untouched');

select * from finish();
rollback;
