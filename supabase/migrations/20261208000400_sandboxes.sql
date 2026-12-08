-- Demo sandboxes: each anonymous visitor gets a private copy of the synthetic businesses.
-- Visitor isolation is tenant isolation: the same RLS separates both.

insert into public.capabilities (key, name, description) values
  ('messaging', 'Messaging', 'WhatsApp inbound routing, contacts and conversations'),
  ('booking', 'Booking assistant', 'AI-assisted appointment proposals with deterministic guards'),
  ('recruitment', 'Recruitment', 'Versioned interview questions and interview history'),
  ('gallery', 'Client gallery', 'Private photo galleries with selection limits and expiry');

create function app.random_slot_code() returns text
language sql volatile
set search_path = ''
as $$
  select 'S-' || string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 1 + (get_byte(b, i) % 31), 1), '' order by i)
  from (select extensions.gen_random_bytes(5) as b) r, generate_series(0, 4) i;
$$;

-- Synthetic business definitions. Differences between businesses live here as data.
create function app.demo_business_definitions() returns jsonb
language sql immutable
set search_path = ''
as $$
  select '[
    {"slug": "aurora", "name": "Aurora Residences", "industry": "Residential building management",
     "timezone": "America/New_York", "locale": "en", "brand": {"color": "#3b6e8f", "initials": "AR"},
     "phone_number_id": "100000000000001", "display_phone": "+1 555 0101",
     "capabilities": {
       "messaging": {"greeting": "Aurora Residences front desk"},
       "booking": {"rejected_slot_rerequest": "handoff", "resource": "Maintenance visit",
                   "local_times": ["09:00", "11:00", "14:00", "16:00"],
                   "templates": {"offer": "Our building team can come by on {time}. Does that work?"}}},
     "contacts": [["15550170001", "Dana Whitfield", "The kitchen tap in 4B is leaking again."],
                  ["15550170002", "Omar Haddad", "Can I book the rooftop for Saturday?"]]},
    {"slug": "forma", "name": "Forma Studio", "industry": "Photography",
     "timezone": "America/Sao_Paulo", "locale": "pt-BR", "brand": {"color": "#8a5a44", "initials": "FS"},
     "phone_number_id": "100000000000002", "display_phone": "+1 555 0102",
     "capabilities": {
       "messaging": {"greeting": "Forma Studio"},
       "booking": {"rejected_slot_rerequest": "decline", "resource": "Studio A",
                   "local_times": ["10:00", "13:00", "15:30"],
                   "templates": {"offer": "We can photograph you on {time} in {resource}. Shall we hold it?"}},
       "gallery": {"expiry_days": 7, "reminder_hours": 48}},
     "contacts": [["15550170003", "Lia Moretti", "Hi! I would like to book a portrait session."]]},
    {"slug": "meridian", "name": "Meridian Talent", "industry": "Recruitment",
     "timezone": "Europe/Lisbon", "locale": "en", "brand": {"color": "#4d6b3c", "initials": "MT"},
     "phone_number_id": "100000000000003", "display_phone": "+1 555 0103",
     "capabilities": {
       "messaging": {"greeting": "Meridian Talent"},
       "booking": {"rejected_slot_rerequest": "decline", "resource": "Video interview",
                   "local_times": ["09:30", "11:30", "14:30", "16:30"],
                   "templates": {"offer": "Your interview could be on {time} ({resource}). Does that suit you?"}},
       "recruitment": {"default_template": "Product engineer"}},
     "contacts": [["15550170004", "Sam Okafor", "Hello, I applied for the product engineer role."]]}
  ]'::jsonb;
$$;

create function app.seed_sandbox(p_sandbox_id uuid, p_visitor_id uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_def jsonb;
  v_tenant_id uuid;
  v_persona_id uuid;
  v_channel_id uuid;
  v_contact jsonb;
  v_contact_id uuid;
  v_conversation_id uuid;
  v_cap record;
  v_day date;
  v_time text;
  v_start timestamptz;
  v_n integer := 0;
begin
  for v_def in select * from jsonb_array_elements(app.demo_business_definitions()) loop
    insert into public.tenants (sandbox_id, slug, name, industry, timezone, locale, brand)
    values (p_sandbox_id, v_def ->> 'slug', v_def ->> 'name', v_def ->> 'industry', v_def ->> 'timezone',
            v_def ->> 'locale', v_def -> 'brand')
    returning id into v_tenant_id;

    v_persona_id := gen_random_uuid();
    insert into public.principals (id, sandbox_id, kind, display_name)
    values (v_persona_id, p_sandbox_id, 'persona', (v_def ->> 'name') || ' staff');
    insert into public.memberships (tenant_id, principal_id, sandbox_id, role)
    values (v_tenant_id, v_persona_id, p_sandbox_id, 'staff');

    if p_visitor_id is not null then
      insert into public.memberships (tenant_id, principal_id, sandbox_id, role)
      values (v_tenant_id, p_visitor_id, p_sandbox_id, 'owner');
    end if;

    for v_cap in select key, value from jsonb_each(v_def -> 'capabilities') loop
      insert into public.tenant_capabilities (tenant_id, capability_key, enabled, config)
      values (v_tenant_id, v_cap.key, true, v_cap.value);
    end loop;

    insert into public.channels (tenant_id, sandbox_id, phone_number_id, display_phone)
    values (v_tenant_id, p_sandbox_id, v_def ->> 'phone_number_id', v_def ->> 'display_phone')
    returning id into v_channel_id;

    -- Slots over the next ten local weekdays.
    for v_day in
      select d::date from generate_series(
        (now() at time zone (v_def ->> 'timezone'))::date + 1,
        (now() at time zone (v_def ->> 'timezone'))::date + 14, interval '1 day') d
      where extract(isodow from d) < 6
      limit 10
    loop
      for v_time in select jsonb_array_elements_text(v_def -> 'capabilities' -> 'booking' -> 'local_times') loop
        v_start := (v_day + v_time::time) at time zone (v_def ->> 'timezone');
        insert into public.slots (tenant_id, code, starts_at, ends_at, resource_label)
        values (v_tenant_id, app.random_slot_code(), v_start, v_start + interval '1 hour',
                v_def -> 'capabilities' -> 'booking' ->> 'resource');
      end loop;
    end loop;

    -- A few synthetic past conversations so the inbox is not empty.
    for v_contact in select * from jsonb_array_elements(v_def -> 'contacts') loop
      v_n := v_n + 1;
      insert into public.contacts (tenant_id, wa_id, name)
      values (v_tenant_id, v_contact ->> 0, v_contact ->> 1) returning id into v_contact_id;
      insert into public.conversations (tenant_id, contact_id, channel_id, last_message_at)
      values (v_tenant_id, v_contact_id, v_channel_id, now() - (v_n || ' hours')::interval)
      returning id into v_conversation_id;
      insert into public.messages (tenant_id, conversation_id, channel_id, direction, provider_message_id, kind,
                                   body, payload, provider_timestamp, created_at)
      values (v_tenant_id, v_conversation_id, v_channel_id, 'inbound', 'wamid.seed.' || v_n, 'text',
              v_contact ->> 2, '{"synthetic": true}', now() - (v_n || ' hours')::interval,
              now() - (v_n || ' hours')::interval);
    end loop;

    perform app.audit(p_sandbox_id, v_tenant_id, 'system', 'tenant.seeded', 'tenant', v_tenant_id,
                      jsonb_build_object('synthetic', true));
  end loop;
end;
$$;

create function app.create_reference_sandbox() returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
  v_id uuid;
begin
  select id into v_id from public.sandboxes where kind = 'reference';
  if v_id is null then
    insert into public.sandboxes (kind) values ('reference') returning id into v_id;
    perform app.seed_sandbox(v_id, null);
  end if;
  return v_id;
end;
$$;

-- Called by the browser right after anonymous sign-in. Idempotent per user.
create function public.provision_sandbox() returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_sandbox public.sandboxes;
  v_active integer;
begin
  if v_uid is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;

  select * into v_sandbox from public.sandboxes where owner_user_id = v_uid;
  if not found then
    perform app.hit_rate_limit('provision:global', 60, interval '1 minute');
    select count(*) into v_active from public.sandboxes where kind = 'visitor';
    if v_active >= 300 then
      raise exception 'demo capacity reached, try again later' using errcode = 'MO010';
    end if;
    begin
      insert into public.sandboxes (kind, owner_user_id, expires_at)
      values ('visitor', v_uid, now() + interval '24 hours')
      returning * into v_sandbox;
      insert into public.principals (id, sandbox_id, kind, display_name)
      values (v_uid, v_sandbox.id, 'visitor', 'You (demo visitor)');
      perform app.seed_sandbox(v_sandbox.id, v_uid);
    exception when unique_violation then
      select * into v_sandbox from public.sandboxes where owner_user_id = v_uid;
    end;
  end if;

  return jsonb_build_object(
    'sandbox_id', v_sandbox.id,
    'expires_at', v_sandbox.expires_at,
    'first_tenant', (select t.slug from public.tenants t where t.sandbox_id = v_sandbox.id order by t.created_at, t.slug limit 1));
end;
$$;

-- Throws the caller's sandbox away and builds a fresh one.
create function public.reset_sandbox() returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'sign in first' using errcode = '42501';
  end if;
  perform app.hit_rate_limit('reset:' || v_uid, 5, interval '1 minute');
  delete from public.sandboxes where owner_user_id = v_uid;
  return public.provision_sandbox();
end;
$$;

create function app.purge_expired_sandboxes() returns integer
language plpgsql security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  delete from public.sandboxes where kind = 'visitor' and expires_at < now();
  get diagnostics v_count = row_count;
  delete from private.rate_limits where window_start < now() - interval '1 day';
  return v_count;
end;
$$;

-- Lists every public table with its RLS state and policy count (health card, tests).
create function public.rls_coverage() returns table (table_name text, rls_enabled boolean, policy_count integer)
language sql stable security definer
set search_path = ''
as $$
  select c.relname::text, c.relrowsecurity,
         (select count(*)::integer from pg_catalog.pg_policies p
          where p.schemaname = 'public' and p.tablename = c.relname)
  from pg_catalog.pg_class c
  join pg_catalog.pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r'
  order by 1;
$$;

revoke execute on function app.random_slot_code(), app.demo_business_definitions(), app.seed_sandbox(uuid, uuid),
  app.create_reference_sandbox(), app.purge_expired_sandboxes() from public, anon, authenticated;
revoke execute on function public.provision_sandbox(), public.reset_sandbox(), public.rls_coverage()
  from public, anon;
grant execute on function public.provision_sandbox(), public.reset_sandbox(), public.rls_coverage()
  to authenticated;

create extension if not exists pg_cron;
select cron.schedule('purge-expired-sandboxes', '17 * * * *', 'select app.purge_expired_sandboxes()');
