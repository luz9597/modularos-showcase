-- Isolation Lab: live probes as a staff persona, always rolled back.
--
-- The lab-probe Edge Function connects as lab_runner, a login role that holds no
-- privileges of its own (NOINHERIT) and may only switch to `authenticated`. Each probe
-- runs as: begin; set local role authenticated; set request.jwt.claims to one persona
-- of the caller's own sandbox; one predefined statement; rollback.
-- The password is never in a migration: scripts/set-lab-runner-password.sh sets it.

do $$
begin
  if not exists (select 1 from pg_roles where rolname = 'lab_runner') then
    create role lab_runner login noinherit nosuperuser nocreatedb nocreaterole noreplication nobypassrls;
  end if;
end $$;

grant authenticated to lab_runner;
alter role lab_runner set statement_timeout = '3s';
alter role lab_runner set idle_in_transaction_session_timeout = '10s';

-- What the caller may probe: the personas and businesses of their own sandbox, nothing
-- else. Called with the caller's JWT before any probe runs; also the rate limit.
create function public.lab_personas() returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_sandbox uuid := app.owned_sandbox();
begin
  if v_sandbox is null then
    raise exception 'only a demo visitor can run probes in their own sandbox' using errcode = '42501';
  end if;
  perform app.hit_rate_limit('lab:' || v_sandbox, 60, interval '1 minute');
  return jsonb_build_object(
    'sandbox_id', v_sandbox,
    'personas', coalesce((
      select jsonb_agg(jsonb_build_object('principal_id', p.id, 'display_name', p.display_name,
                                          'tenant_id', t.id, 'slug', t.slug, 'name', t.name)
                       order by t.created_at, t.slug)
      from public.principals p
      join public.memberships m on m.principal_id = p.id and m.role = 'staff'
      join public.tenants t on t.id = m.tenant_id
      where p.sandbox_id = v_sandbox and p.kind = 'persona'), '[]'),
    'tenants', coalesce((
      select jsonb_agg(jsonb_build_object('tenant_id', t.id, 'slug', t.slug, 'name', t.name)
                       order by t.created_at, t.slug)
      from public.tenants t where t.sandbox_id = v_sandbox), '[]'));
end;
$$;

revoke execute on function public.lab_personas() from public, anon;
grant execute on function public.lab_personas() to authenticated;
