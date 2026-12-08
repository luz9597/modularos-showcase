-- The Isolation Lab's login role holds nothing itself and can only become `authenticated`.
begin;
select plan(10);

select is((select rolcanlogin and not rolinherit and not rolsuper and not rolcreaterole and not rolcreatedb
                  and not rolbypassrls and not rolreplication
           from pg_roles where rolname = 'lab_runner'), true,
  'lab_runner can log in and has no other attribute, and does not inherit');

select set_eq(
  $$ select r.rolname::text from pg_auth_members m join pg_roles r on r.oid = m.roleid
     where m.member = (select oid from pg_roles where rolname = 'lab_runner') $$,
  array['authenticated'],
  'lab_runner is a member of authenticated and nothing else');

select is_empty(
  $$ select table_schema, table_name from information_schema.role_table_grants where grantee = 'lab_runner' $$,
  'lab_runner has no table grants of its own');

-- What a session logged in as lab_runner may do. SET ROLE is checked against the
-- session user, so these are catalog checks; the integration suite logs in for real.
select is(has_table_privilege('lab_runner', 'public.tenants', 'select'), false,
  'as itself, lab_runner cannot read a table');
select is(pg_has_role('lab_runner', 'service_role', 'SET'), false, 'lab_runner cannot become service_role');
select is(pg_has_role('lab_runner', 'postgres', 'SET'), false, 'lab_runner cannot become postgres');
select is(pg_has_role('lab_runner', 'authenticated', 'SET'), true, 'lab_runner can become authenticated, as the probes do');

-- lab_personas: only the caller's own sandbox.
create temp table c (k text primary key, v uuid);
do $$
declare v_user uuid := 'ffffffff-0000-4000-8000-00000000000b'; v_other uuid := 'ffffffff-0000-4000-8000-00000000000c';
begin
  insert into auth.users (id, aud, role, is_anonymous) values (v_user, 'authenticated', 'authenticated', true),
    (v_other, 'authenticated', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_other, 'role', 'authenticated')::text, true);
  perform public.provision_sandbox();
  perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  perform public.provision_sandbox();
  insert into c values ('user', v_user), ('other', v_other);
  insert into c select 'persona', m.principal_id from public.memberships m
    join public.tenants t on t.id = m.tenant_id join public.sandboxes s on s.id = t.sandbox_id
    where s.owner_user_id = v_user and m.role = 'staff' limit 1;
end $$;

select is((select count(*)::int from jsonb_array_elements(public.lab_personas() -> 'personas') p
           where (p ->> 'principal_id')::uuid in (
             select pr.id from public.principals pr join public.sandboxes s on s.id = pr.sandbox_id
             where s.owner_user_id = (select v from c where k = 'user'))), 3,
  'lab_personas lists the three staff personas of the caller''s sandbox');
select is((select count(*)::int from jsonb_array_elements(public.lab_personas() -> 'personas') p
           where (p ->> 'principal_id')::uuid in (
             select pr.id from public.principals pr join public.sandboxes s on s.id = pr.sandbox_id
             where s.owner_user_id = (select v from c where k = 'other'))), 0,
  'and none of another visitor''s personas');

select set_config('request.jwt.claims', json_build_object('sub', (select v from c where k = 'persona'), 'role', 'authenticated')::text, true);
select throws_ok($$ select public.lab_personas() $$, '42501', null,
  'a staff persona owns no sandbox, so it cannot list probe targets');

select * from finish();
rollback;
