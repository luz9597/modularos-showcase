-- Client photo gallery, built on capabilities that already exist (contacts, appointments)
-- plus packages. Access is by an unguessable link; only its SHA-256 is stored.
-- Selection limits, confirmation and expiry are enforced here, whatever the client sends.

create table public.packages (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  name text not null,
  photo_limit integer not null check (photo_limit between 1 and 100),
  unique (tenant_id, id)
);

create table public.galleries (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  contact_id uuid not null,
  appointment_id uuid,
  package_id uuid not null,
  title text not null check (length(title) between 2 and 120),
  token_hash bytea unique check (octet_length(token_hash) = 32),
  status text not null default 'active' check (status in ('active', 'confirmed')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  confirmed_at timestamptz,
  unique (tenant_id, id),
  check ((status = 'confirmed') = (confirmed_at is not null)),
  check (expires_at > created_at),
  foreign key (tenant_id) references public.tenants (id) on delete cascade,
  foreign key (tenant_id, contact_id) references public.contacts (tenant_id, id) on delete cascade,
  foreign key (tenant_id, appointment_id) references public.appointments (tenant_id, id) on delete set null (appointment_id),
  foreign key (tenant_id, package_id) references public.packages (tenant_id, id)
);

create table public.gallery_photos (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  gallery_id uuid not null,
  storage_path text not null check (storage_path ~ '^[a-z0-9/_.-]{3,200}$'),
  width integer not null check (width > 0),
  height integer not null check (height > 0),
  position smallint not null,
  alt text not null default '',
  unique (tenant_id, id),
  unique (gallery_id, id),
  unique (gallery_id, position),
  foreign key (tenant_id, gallery_id) references public.galleries (tenant_id, id) on delete cascade
);

create table public.gallery_selections (
  gallery_id uuid not null,
  photo_id uuid not null,
  tenant_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (gallery_id, photo_id),
  -- The photo must belong to this gallery, not just to this tenant.
  foreign key (gallery_id, photo_id) references public.gallery_photos (gallery_id, id) on delete cascade,
  foreign key (tenant_id, gallery_id) references public.galleries (tenant_id, id) on delete cascade
);

-- Serialised on the gallery row, so two parallel selects cannot both take the last place.
create function app.gallery_selection_guard() returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_gallery public.galleries;
  v_limit integer;
  v_count integer;
begin
  if tg_op = 'DELETE' and current_user = (
       select pg_catalog.pg_get_userbyid(c.relowner) from pg_catalog.pg_class c where c.oid = tg_relid) then
    return old;
  end if;
  select * into v_gallery from public.galleries where id = coalesce(new.gallery_id, old.gallery_id) for update;
  if v_gallery.status <> 'active' then
    raise exception 'selection is confirmed and can no longer change' using errcode = 'MO009';
  end if;
  if v_gallery.expires_at <= now() then
    raise exception 'gallery has expired' using errcode = 'MO009';
  end if;
  if tg_op = 'INSERT' then
    select p.photo_limit into v_limit from public.packages p where p.id = v_gallery.package_id;
    select count(*) into v_count from public.gallery_selections where gallery_id = v_gallery.id;
    if v_count >= v_limit then
      raise exception 'package allows % photos', v_limit using errcode = 'MO008';
    end if;
  end if;
  return coalesce(new, old);
end;
$$;

create trigger gallery_selections_guard
  before insert or delete on public.gallery_selections
  for each row execute function app.gallery_selection_guard();

create table public.gallery_download_events (
  id bigint generated always as identity primary key,
  tenant_id uuid not null,
  gallery_id uuid not null,
  photo_id uuid,
  kind text not null check (kind in ('single', 'zip')),
  -- What the server can know. "Saved on the device" is deliberately not a state.
  stage text not null check (stage in ('initiated', 'url_issued', 'server_completed')),
  created_at timestamptz not null default now(),
  check ((kind = 'single') = (photo_id is not null)),
  foreign key (tenant_id, gallery_id) references public.galleries (tenant_id, id) on delete cascade,
  foreign key (gallery_id, photo_id) references public.gallery_photos (gallery_id, id) on delete cascade
);
create index gallery_download_events_gallery on public.gallery_download_events (gallery_id, created_at);

create trigger gallery_download_events_append_only
  before update or delete on public.gallery_download_events
  for each row execute function app.reject_mutation();
create trigger gallery_download_events_no_truncate
  before truncate on public.gallery_download_events
  for each statement execute function app.reject_mutation();

create table public.gallery_reminders (
  gallery_id uuid not null,
  kind text not null check (kind in ('expiry_soon')),
  tenant_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (gallery_id, kind),
  foreign key (tenant_id, gallery_id) references public.galleries (tenant_id, id) on delete cascade
);

-- ---------------------------------------------------------------------------
-- Token helpers
-- ---------------------------------------------------------------------------

create function app.token_hash(p_token text) returns bytea
language sql immutable
set search_path = ''
as $$
  select extensions.digest(convert_to(p_token, 'UTF8'), 'sha256');
$$;

-- Resolves a raw token to a gallery. Invalid and expired tokens look the same to callers.
create function app.gallery_for_token(p_token text, p_lock boolean default false) returns public.galleries
language plpgsql security definer
set search_path = ''
as $$
declare
  v_gallery public.galleries;
begin
  if p_token is null or p_token !~ '^[A-Za-z0-9_-]{43}$' then
    raise exception 'gallery not available' using errcode = 'MO009';
  end if;
  if p_lock then
    select * into v_gallery from public.galleries where token_hash = app.token_hash(p_token) for update;
  else
    select * into v_gallery from public.galleries where token_hash = app.token_hash(p_token);
  end if;
  if v_gallery.id is null or v_gallery.expires_at <= now() then
    raise exception 'gallery not available' using errcode = 'MO009';
  end if;
  return v_gallery;
end;
$$;

-- ---------------------------------------------------------------------------
-- Public token API (anon). Every call is scoped by the token alone.
-- ---------------------------------------------------------------------------

create function public.gallery_view(p_token text) returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_g public.galleries;
begin
  v_g := app.gallery_for_token(p_token);
  return jsonb_build_object(
    'gallery', jsonb_build_object(
      'title', v_g.title,
      'business', (select jsonb_build_object('name', t.name, 'brand', t.brand, 'timezone', t.timezone)
                   from public.tenants t where t.id = v_g.tenant_id),
      'client_first_name', (select split_part(coalesce(c.name, ''), ' ', 1) from public.contacts c where c.id = v_g.contact_id),
      'status', v_g.status,
      'expires_at', v_g.expires_at,
      'confirmed_at', v_g.confirmed_at,
      'photo_limit', (select p.photo_limit from public.packages p where p.id = v_g.package_id),
      'package', (select p.name from public.packages p where p.id = v_g.package_id),
      'selected_count', (select count(*) from public.gallery_selections s where s.gallery_id = v_g.id)),
    'photos', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', ph.id, 'storage_path', ph.storage_path, 'width', ph.width, 'height', ph.height,
        'position', ph.position, 'alt', ph.alt,
        'selected', exists (select 1 from public.gallery_selections s where s.gallery_id = v_g.id and s.photo_id = ph.id))
        order by ph.position)
      from public.gallery_photos ph where ph.gallery_id = v_g.id), '[]'));
end;
$$;

create function public.gallery_select(p_token text, p_photo_id uuid, p_selected boolean) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_g public.galleries;
begin
  perform app.hit_rate_limit('gallery-select:' || left(p_token, 12), 120, interval '1 minute');
  v_g := app.gallery_for_token(p_token);
  -- Checked here too: a no-op delete fires no row trigger, and a confirmed selection must
  -- refuse every change, not only the ones that touch a row.
  if v_g.status <> 'active' then
    raise exception 'selection is confirmed and can no longer change' using errcode = 'MO009';
  end if;
  if p_selected then
    insert into public.gallery_selections (gallery_id, photo_id, tenant_id)
    values (v_g.id, p_photo_id, v_g.tenant_id) on conflict do nothing;
  else
    delete from public.gallery_selections where gallery_id = v_g.id and photo_id = p_photo_id;
  end if;
  return jsonb_build_object('selected_count', (select count(*) from public.gallery_selections where gallery_id = v_g.id));
end;
$$;

create function public.gallery_confirm(p_token text) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_g public.galleries;
  v_count integer;
begin
  v_g := app.gallery_for_token(p_token, true);
  if v_g.status = 'confirmed' then
    return jsonb_build_object('status', 'confirmed', 'confirmed_at', v_g.confirmed_at);
  end if;
  select count(*) into v_count from public.gallery_selections where gallery_id = v_g.id;
  if v_count = 0 then
    raise exception 'choose at least one photo first' using errcode = '22023';
  end if;
  update public.galleries set status = 'confirmed', confirmed_at = now() where id = v_g.id;
  perform app.audit((select sandbox_id from public.tenants where id = v_g.tenant_id), v_g.tenant_id,
                    'gallery client', 'gallery.selection_confirmed', 'gallery', v_g.id, jsonb_build_object('photos', v_count));
  return jsonb_build_object('status', 'confirmed', 'confirmed_at', now(), 'selected_count', v_count);
end;
$$;

-- Called by the gallery-access Edge Function (service role), which also signs storage URLs.
create function public.gallery_record_download(p_token text, p_photo_id uuid, p_kind text, p_stage text) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_g public.galleries;
begin
  v_g := app.gallery_for_token(p_token);
  insert into public.gallery_download_events (tenant_id, gallery_id, photo_id, kind, stage)
  values (v_g.tenant_id, v_g.id, p_photo_id, p_kind, p_stage);
end;
$$;

-- ---------------------------------------------------------------------------
-- Staff API
-- ---------------------------------------------------------------------------

-- Issues a fresh link. The raw token is returned once and never stored.
create function public.issue_gallery_link(p_gallery_id uuid) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
  v_token text;
begin
  select tenant_id into v_tenant from public.galleries where id = p_gallery_id;
  if v_tenant is null then
    raise exception 'unknown gallery' using errcode = '22023';
  end if;
  perform app.assert_writer(v_tenant);
  v_token := translate(rtrim(encode(extensions.gen_random_bytes(32), 'base64'), '='), '+/', '-_');
  update public.galleries set token_hash = app.token_hash(v_token) where id = p_gallery_id;
  perform app.audit((select sandbox_id from public.tenants where id = v_tenant), v_tenant,
                    coalesce(auth.uid()::text, 'service'), 'gallery.link_issued', 'gallery', p_gallery_id,
                    '{"note": "previous link, if any, stopped working"}');
  return jsonb_build_object('token', v_token);
end;
$$;

-- Reminder eligibility: active, no download yet, expiring within the tenant's window.
-- Idempotent: a gallery gets at most one reminder of each kind, however often this runs.
create function app.run_gallery_reminders(p_tenant_id uuid default null) returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  insert into public.gallery_reminders (gallery_id, kind, tenant_id)
  select g.id, 'expiry_soon', g.tenant_id
  from public.galleries g
  left join public.tenant_capabilities tc on tc.tenant_id = g.tenant_id and tc.capability_key = 'gallery'
  where (p_tenant_id is null or g.tenant_id = p_tenant_id)
    and g.expires_at > now()
    and g.expires_at <= now() + make_interval(hours => coalesce((tc.config ->> 'reminder_hours')::int, 48))
    and not exists (select 1 from public.gallery_download_events d where d.gallery_id = g.id)
  on conflict do nothing;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;

create function public.run_gallery_reminders(p_tenant_id uuid) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
begin
  perform app.assert_writer(p_tenant_id);
  return jsonb_build_object('new_reminders', app.run_gallery_reminders(p_tenant_id));
end;
$$;

-- ---------------------------------------------------------------------------
-- RLS and privileges
-- ---------------------------------------------------------------------------

alter table public.packages enable row level security;
alter table public.galleries enable row level security;
alter table public.gallery_photos enable row level security;
alter table public.gallery_selections enable row level security;
alter table public.gallery_download_events enable row level security;
alter table public.gallery_reminders enable row level security;

create policy packages_select_member on public.packages
  for select to authenticated using (tenant_id in (select app.member_tenant_ids()));
create policy galleries_select_member on public.galleries
  for select to authenticated using (tenant_id in (select app.member_tenant_ids()));
create policy gallery_photos_select_member on public.gallery_photos
  for select to authenticated using (tenant_id in (select app.member_tenant_ids()));
create policy gallery_selections_select_member on public.gallery_selections
  for select to authenticated using (tenant_id in (select app.member_tenant_ids()));
create policy gallery_download_events_select_member on public.gallery_download_events
  for select to authenticated using (tenant_id in (select app.member_tenant_ids()));
create policy gallery_reminders_select_member on public.gallery_reminders
  for select to authenticated using (tenant_id in (select app.member_tenant_ids()));

revoke all on public.packages, public.galleries, public.gallery_photos, public.gallery_selections,
  public.gallery_download_events, public.gallery_reminders from anon, authenticated;
grant select on public.packages, public.gallery_photos, public.gallery_selections,
  public.gallery_download_events, public.gallery_reminders to authenticated;
-- Members see galleries but never the token hash.
grant select (id, tenant_id, contact_id, appointment_id, package_id, title, status, created_at, expires_at, confirmed_at)
  on public.galleries to authenticated;

revoke execute on function app.gallery_selection_guard(), app.token_hash(text), app.gallery_for_token(text, boolean),
  app.run_gallery_reminders(uuid) from public, anon, authenticated;
revoke execute on function public.gallery_view(text), public.gallery_select(text, uuid, boolean),
  public.gallery_confirm(text), public.gallery_record_download(text, uuid, text, text),
  public.issue_gallery_link(uuid), public.run_gallery_reminders(uuid) from public;
grant execute on function public.gallery_view(text), public.gallery_select(text, uuid, boolean),
  public.gallery_confirm(text) to anon, authenticated, service_role;
revoke execute on function public.gallery_record_download(text, uuid, text, text) from anon, authenticated;
grant execute on function public.gallery_record_download(text, uuid, text, text) to service_role;
revoke execute on function public.issue_gallery_link(uuid), public.run_gallery_reminders(uuid) from anon;
grant execute on function public.issue_gallery_link(uuid), public.run_gallery_reminders(uuid) to authenticated, service_role;

select cron.schedule('gallery-reminders', '23 * * * *', 'select app.run_gallery_reminders()');

-- ---------------------------------------------------------------------------
-- Seed: businesses with the gallery capability get a package and three galleries at
-- different ages (fresh, expiring soon, expired), each over the same demo photo set.
-- ---------------------------------------------------------------------------

create function app.seed_gallery(p_tenant_id uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_package uuid;
  v_contact uuid;
  v_days integer;
  v_age record;
  v_gallery uuid;
begin
  select coalesce((config ->> 'expiry_days')::int, 7) into v_days
  from public.tenant_capabilities where tenant_id = p_tenant_id and capability_key = 'gallery';

  insert into public.packages (tenant_id, name, photo_limit) values (p_tenant_id, 'Portrait session', 10)
  returning id into v_package;
  select id into v_contact from public.contacts where tenant_id = p_tenant_id order by created_at limit 1;

  for v_age in select * from (values
    ('Portrait session, studio A', interval '1 hour'),
    ('Family session, garden', make_interval(days => v_days) - interval '30 hours'),
    ('Headshots, autumn', make_interval(days => v_days) + interval '1 day')
  ) as t(title, age)
  loop
    insert into public.galleries (tenant_id, contact_id, package_id, title, created_at, expires_at)
    values (p_tenant_id, v_contact, v_package, v_age.title, now() - v_age.age,
            now() - v_age.age + make_interval(days => v_days))
    returning id into v_gallery;
    insert into public.gallery_photos (tenant_id, gallery_id, storage_path, width, height, position, alt)
    select p_tenant_id, v_gallery, 'demo/photo-' || lpad(n::text, 2, '0') || '.webp', 1200, 1500, n,
           'Demo photograph ' || n
    from generate_series(1, 24) n;
  end loop;
end;
$$;

create or replace function app.seed_sandbox(p_sandbox_id uuid, p_visitor_id uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_row record;
begin
  perform app.seed_sandbox_base(p_sandbox_id, p_visitor_id);
  for v_row in
    select t.id, tc.capability_key from public.tenants t
    join public.tenant_capabilities tc on tc.tenant_id = t.id and tc.enabled
    where t.sandbox_id = p_sandbox_id and tc.capability_key in ('recruitment', 'gallery')
  loop
    if v_row.capability_key = 'recruitment' then
      perform app.seed_recruitment(v_row.id);
    else
      perform app.seed_gallery(v_row.id);
    end if;
  end loop;
end;
$$;

revoke execute on function app.seed_gallery(uuid), app.seed_sandbox(uuid, uuid) from public, anon, authenticated;

select app.seed_gallery(t.id)
from public.tenants t
join public.tenant_capabilities tc on tc.tenant_id = t.id and tc.capability_key = 'gallery' and tc.enabled
where not exists (select 1 from public.packages p where p.tenant_id = t.id);
