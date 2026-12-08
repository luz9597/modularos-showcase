-- Tenancy: sandboxes, tenants, principals, memberships, capabilities, audit, rate limits.
-- Every invariant the app relies on is enforced here, not in TypeScript.

create schema if not exists app;
create schema if not exists private;

revoke all on schema app from public;
revoke all on schema private from public;
grant usage on schema app to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Generic helpers
-- ---------------------------------------------------------------------------

create function app.is_valid_timezone(p_tz text) returns boolean
language plpgsql immutable
set search_path = ''
as $$
begin
  perform timestamptz '2000-01-01 00:00:00+00' at time zone p_tz;
  return true;
exception when others then
  return false;
end;
$$;

-- Append-only guard shared by history tables. SQLSTATE MO001.
-- One exception: a DELETE running as the table owner. Foreign key cascades run as the
-- owner, so purging a whole sandbox (which deletes its history with it) still works,
-- while every application role, service_role included, is refused.
create function app.reject_mutation() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and current_user = (
       select pg_catalog.pg_get_userbyid(c.relowner) from pg_catalog.pg_class c where c.oid = tg_relid) then
    return old;
  end if;
  raise exception '% is append-only (% refused)', tg_table_name, tg_op
    using errcode = 'MO001';
end;
$$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------

create table public.sandboxes (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('visitor', 'reference')),
  owner_user_id uuid unique references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  constraint sandboxes_owner_matches_kind
    check ((kind = 'reference') = (owner_user_id is null)),
  constraint sandboxes_visitor_expires
    check ((kind = 'visitor') = (expires_at is not null))
);
create unique index sandboxes_single_reference on public.sandboxes (kind) where kind = 'reference';
create index sandboxes_expires_at on public.sandboxes (expires_at) where kind = 'visitor';

create table public.tenants (
  id uuid primary key default gen_random_uuid(),
  sandbox_id uuid not null references public.sandboxes (id) on delete cascade,
  slug text not null check (slug ~ '^[a-z0-9][a-z0-9-]{1,39}$'),
  name text not null check (length(name) between 2 and 80),
  industry text not null check (length(industry) between 2 and 80),
  timezone text not null check (app.is_valid_timezone(timezone)),
  locale text not null default 'en' check (locale ~ '^[a-z]{2}(-[A-Z]{2})?$'),
  brand jsonb not null default '{}' check (jsonb_typeof(brand) = 'object'),
  created_at timestamptz not null default now(),
  unique (sandbox_id, slug),
  unique (id, sandbox_id)
);

create table public.principals (
  id uuid primary key,
  sandbox_id uuid not null references public.sandboxes (id) on delete cascade,
  kind text not null check (kind in ('visitor', 'persona')),
  display_name text not null,
  created_at timestamptz not null default now(),
  unique (id, sandbox_id)
);

create table public.memberships (
  tenant_id uuid not null,
  principal_id uuid not null,
  sandbox_id uuid not null,
  role text not null check (role in ('owner', 'staff', 'viewer')),
  created_at timestamptz not null default now(),
  primary key (tenant_id, principal_id),
  -- A principal can only join tenants of its own sandbox.
  foreign key (tenant_id, sandbox_id) references public.tenants (id, sandbox_id) on delete cascade,
  foreign key (principal_id, sandbox_id) references public.principals (id, sandbox_id) on delete cascade
);
create index memberships_principal on public.memberships (principal_id);

create table public.capabilities (
  key text primary key check (key ~ '^[a-z_]+$'),
  name text not null,
  description text not null
);

create table public.tenant_capabilities (
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  capability_key text not null references public.capabilities (key),
  enabled boolean not null default true,
  config jsonb not null default '{}' check (jsonb_typeof(config) = 'object'),
  updated_at timestamptz not null default now(),
  primary key (tenant_id, capability_key)
);

create table public.audit_events (
  id bigint generated always as identity primary key,
  tenant_id uuid references public.tenants (id) on delete cascade,
  sandbox_id uuid not null references public.sandboxes (id) on delete cascade,
  actor text not null,
  action text not null,
  subject_type text,
  subject_id uuid,
  data jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index audit_events_tenant_created on public.audit_events (tenant_id, created_at desc);
create index audit_events_sandbox_created on public.audit_events (sandbox_id, created_at desc);

create trigger audit_events_append_only
  before update or delete on public.audit_events
  for each row execute function app.reject_mutation();
create trigger audit_events_no_truncate
  before truncate on public.audit_events
  for each statement execute function app.reject_mutation();

create table private.rate_limits (
  key text not null,
  window_start timestamptz not null,
  hits integer not null default 0,
  primary key (key, window_start)
);

-- ---------------------------------------------------------------------------
-- Authorization helpers. SECURITY DEFINER so policies can read memberships
-- without granting clients access to them; search_path pinned.
-- ---------------------------------------------------------------------------

create function app.member_tenant_ids() returns setof uuid
language sql stable security definer
set search_path = ''
as $$
  select m.tenant_id from public.memberships m where m.principal_id = (select auth.uid());
$$;

create function app.writer_tenant_ids() returns setof uuid
language sql stable security definer
set search_path = ''
as $$
  select m.tenant_id from public.memberships m
  where m.principal_id = (select auth.uid()) and m.role in ('owner', 'staff');
$$;

create function app.is_member(p_tenant_id uuid) returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.tenant_id = p_tenant_id and m.principal_id = (select auth.uid())
  );
$$;

create function app.can_write(p_tenant_id uuid) returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.memberships m
    where m.tenant_id = p_tenant_id and m.principal_id = (select auth.uid())
      and m.role in ('owner', 'staff')
  );
$$;

-- The sandbox the caller owns (visitors only; staff personas own nothing).
create function app.owned_sandbox() returns uuid
language sql stable security definer
set search_path = ''
as $$
  select s.id from public.sandboxes s where s.owner_user_id = (select auth.uid());
$$;

create function app.current_sandbox() returns uuid
language sql stable security definer
set search_path = ''
as $$
  select p.sandbox_id from public.principals p where p.id = (select auth.uid());
$$;

-- Fixed-window rate limit. Raises MO010 when exceeded.
create function app.hit_rate_limit(p_key text, p_max integer, p_window interval) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_window timestamptz := to_timestamp(
    floor(extract(epoch from now()) / extract(epoch from p_window)) * extract(epoch from p_window));
  v_hits integer;
begin
  insert into private.rate_limits as r (key, window_start, hits)
  values (p_key, v_window, 1)
  on conflict (key, window_start) do update set hits = r.hits + 1
  returning r.hits into v_hits;
  if v_hits > p_max then
    raise exception 'rate limit exceeded for %', split_part(p_key, ':', 1)
      using errcode = 'MO010';
  end if;
end;
$$;

create function app.audit(
  p_sandbox_id uuid, p_tenant_id uuid, p_actor text, p_action text,
  p_subject_type text, p_subject_id uuid, p_data jsonb default '{}'
) returns void
language sql security definer
set search_path = ''
as $$
  insert into public.audit_events (sandbox_id, tenant_id, actor, action, subject_type, subject_id, data)
  values (p_sandbox_id, p_tenant_id, p_actor, p_action, p_subject_type, p_subject_id, coalesce(p_data, '{}'));
$$;

-- ---------------------------------------------------------------------------
-- Row level security
-- ---------------------------------------------------------------------------

alter table public.sandboxes enable row level security;
alter table public.tenants enable row level security;
alter table public.principals enable row level security;
alter table public.memberships enable row level security;
alter table public.capabilities enable row level security;
alter table public.tenant_capabilities enable row level security;
alter table public.audit_events enable row level security;

create policy sandboxes_select_own on public.sandboxes
  for select to authenticated using (id = (select app.current_sandbox()));

create policy tenants_select_member on public.tenants
  for select to authenticated using (id in (select app.member_tenant_ids()));

-- Yourself, and principals who share a business with you.
create policy principals_select_colleagues on public.principals
  for select to authenticated using (
    id = (select auth.uid())
    or id in (select m.principal_id from public.memberships m
              where m.tenant_id in (select app.member_tenant_ids())));

create policy memberships_select_member on public.memberships
  for select to authenticated using (tenant_id in (select app.member_tenant_ids()));

create policy capabilities_select_all on public.capabilities
  for select to authenticated using (true);

create policy tenant_capabilities_select_member on public.tenant_capabilities
  for select to authenticated using (tenant_id in (select app.member_tenant_ids()));

create policy audit_events_select_member on public.audit_events
  for select to authenticated using (tenant_id in (select app.member_tenant_ids()));

-- ---------------------------------------------------------------------------
-- Privileges: clients read through RLS, and write only through functions.
-- ---------------------------------------------------------------------------

revoke all on all tables in schema public from anon, authenticated;
revoke all on all tables in schema private from anon, authenticated, service_role;
grant select on public.sandboxes, public.tenants, public.principals, public.memberships,
  public.capabilities, public.tenant_capabilities, public.audit_events to authenticated;

revoke execute on all functions in schema app from public, anon;
grant execute on function app.member_tenant_ids(), app.writer_tenant_ids(), app.is_member(uuid),
  app.can_write(uuid), app.current_sandbox(), app.owned_sandbox(), app.is_valid_timezone(text)
  to authenticated, service_role;

alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke execute on functions from public, anon, authenticated;
alter default privileges in schema app revoke execute on functions from public, anon, authenticated;
