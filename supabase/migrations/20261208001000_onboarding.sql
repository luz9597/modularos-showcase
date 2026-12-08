-- Onboarding by configuration.
--
-- Claim: adding a business is a configuration change, not a code change. To make that
-- literally true, the seed and the visitor-facing onboarding now share one function,
-- app.create_tenant(definition). A definition is data: name, number, capabilities and
-- their config. Nothing branches on which business it is.
--
-- public.tenant_config_hashes() fingerprints each business's configuration so the
-- Reuse Lab can show that onboarding a new business leaves the others unchanged.

-- ---------------------------------------------------------------------------
-- One path from definition to business.
-- ---------------------------------------------------------------------------
create function app.create_tenant(p_sandbox_id uuid, p_visitor_id uuid, p_def jsonb) returns uuid
language plpgsql security definer
set search_path = ''
as $$
declare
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
  insert into public.tenants (sandbox_id, slug, name, industry, timezone, locale, brand)
  values (p_sandbox_id, p_def ->> 'slug', p_def ->> 'name', p_def ->> 'industry', p_def ->> 'timezone',
          coalesce(p_def ->> 'locale', 'en'), coalesce(p_def -> 'brand', '{}'))
  returning id into v_tenant_id;

  v_persona_id := gen_random_uuid();
  insert into public.principals (id, sandbox_id, kind, display_name)
  values (v_persona_id, p_sandbox_id, 'persona', (p_def ->> 'name') || ' staff');
  insert into public.memberships (tenant_id, principal_id, sandbox_id, role)
  values (v_tenant_id, v_persona_id, p_sandbox_id, 'staff');

  if p_visitor_id is not null then
    insert into public.memberships (tenant_id, principal_id, sandbox_id, role)
    values (v_tenant_id, p_visitor_id, p_sandbox_id, 'owner');
  end if;

  for v_cap in select key, value from jsonb_each(p_def -> 'capabilities') loop
    insert into public.tenant_capabilities (tenant_id, capability_key, enabled, config)
    values (v_tenant_id, v_cap.key, true, v_cap.value);
  end loop;

  insert into public.channels (tenant_id, sandbox_id, phone_number_id, display_phone)
  values (v_tenant_id, p_sandbox_id, p_def ->> 'phone_number_id', p_def ->> 'display_phone')
  returning id into v_channel_id;

  -- Slots over the next ten local weekdays, when the business books.
  for v_day in
    select d::date from generate_series(
      (now() at time zone (p_def ->> 'timezone'))::date + 1,
      (now() at time zone (p_def ->> 'timezone'))::date + 14, interval '1 day') d
    where extract(isodow from d) < 6
    limit 10
  loop
    for v_time in
      select jsonb_array_elements_text(coalesce(p_def -> 'capabilities' -> 'booking' -> 'local_times', '[]'))
    loop
      v_start := (v_day + v_time::time) at time zone (p_def ->> 'timezone');
      insert into public.slots (tenant_id, code, starts_at, ends_at, resource_label)
      values (v_tenant_id, app.random_slot_code(), v_start, v_start + interval '1 hour',
              p_def -> 'capabilities' -> 'booking' ->> 'resource');
    end loop;
  end loop;

  -- Synthetic past conversations, when the definition has any.
  for v_contact in select * from jsonb_array_elements(coalesce(p_def -> 'contacts', '[]')) loop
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

  return v_tenant_id;
end;
$$;

create or replace function app.seed_sandbox_base(p_sandbox_id uuid, p_visitor_id uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_def jsonb;
  v_tenant_id uuid;
begin
  for v_def in select * from jsonb_array_elements(app.demo_business_definitions()) loop
    v_tenant_id := app.create_tenant(p_sandbox_id, p_visitor_id, v_def);
    perform app.audit(p_sandbox_id, v_tenant_id, 'system', 'tenant.seeded', 'tenant', v_tenant_id,
                      jsonb_build_object('synthetic', true));
  end loop;
end;
$$;

-- ---------------------------------------------------------------------------
-- Visitor onboarding. Only whitelisted fields of the definition are used, every
-- value is checked, and the caller can add businesses only to their own sandbox.
-- ---------------------------------------------------------------------------
create function app.clean_business_definition(p_def jsonb) returns jsonb
language plpgsql stable
set search_path = ''
as $$
declare
  v_caps jsonb := p_def -> 'capabilities';
  v_key text;
  v_cfg jsonb;
  v_clean_caps jsonb := '{}';
  v_booking jsonb;
  v_gallery jsonb;
  v_t text;
  v_templates jsonb := '{}';
  v_tpl record;
begin
  if jsonb_typeof(p_def) <> 'object' or jsonb_typeof(v_caps) <> 'object' or v_caps = '{}' then
    raise exception 'a business needs a definition with at least one capability' using errcode = '22023';
  end if;
  if (p_def -> 'brand' ->> 'color') !~ '^#[0-9a-fA-F]{6}$' or (p_def -> 'brand' ->> 'initials') !~ '^[A-Z]{1,3}$' then
    raise exception 'brand needs a #rrggbb colour and one to three capital initials' using errcode = '22023';
  end if;
  if length(coalesce(p_def ->> 'display_phone', '')) not between 3 and 30 then
    raise exception 'display phone must be 3 to 30 characters' using errcode = '22023';
  end if;

  for v_key, v_cfg in select key, value from jsonb_each(v_caps) loop
    if not exists (select 1 from public.capabilities c where c.key = v_key) then
      raise exception 'unknown capability %', v_key using errcode = '22023';
    end if;
    if jsonb_typeof(v_cfg) <> 'object' or length(v_cfg::text) > 4000 then
      raise exception 'capability % needs a small JSON object as config', v_key using errcode = '22023';
    end if;
  end loop;

  -- Messaging: a greeting at most.
  if v_caps ? 'messaging' then
    if length(coalesce(v_caps -> 'messaging' ->> 'greeting', '')) > 80 then
      raise exception 'greeting is at most 80 characters' using errcode = '22023';
    end if;
    v_clean_caps := v_clean_caps || jsonb_build_object('messaging',
      jsonb_strip_nulls(jsonb_build_object('greeting', v_caps -> 'messaging' ->> 'greeting')));
  end if;

  -- Booking: policy, resource, local times and known templates only.
  if v_caps ? 'booking' then
    v_booking := v_caps -> 'booking';
    if coalesce(v_booking ->> 'rejected_slot_rerequest', 'decline') not in ('decline', 'handoff') then
      raise exception 'rejected_slot_rerequest is decline or handoff' using errcode = '22023';
    end if;
    if jsonb_typeof(v_booking -> 'local_times') <> 'array'
       or jsonb_array_length(v_booking -> 'local_times') not between 1 and 8 then
      raise exception 'booking needs one to eight local times' using errcode = '22023';
    end if;
    for v_t in select jsonb_array_elements_text(v_booking -> 'local_times') loop
      if v_t !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then
        raise exception 'local time % is not HH:MM', v_t using errcode = '22023';
      end if;
    end loop;
    if length(coalesce(v_booking ->> 'resource', '')) not between 2 and 60 then
      raise exception 'booking resource must be 2 to 60 characters' using errcode = '22023';
    end if;
    for v_tpl in select key, value from jsonb_each(coalesce(v_booking -> 'templates', '{}')) loop
      if v_tpl.key not in ('offer', 'rerequest_declined', 'no_slots', 'clarify', 'handoff',
                           'confirm_prompt', 'confirmed', 'slot_taken')
         or jsonb_typeof(v_tpl.value) <> 'string' or length(v_tpl.value #>> '{}') not between 5 and 300 then
        raise exception 'template % is not a known template of 5 to 300 characters', v_tpl.key using errcode = '22023';
      end if;
      v_templates := v_templates || jsonb_build_object(v_tpl.key, v_tpl.value);
    end loop;
    v_clean_caps := v_clean_caps || jsonb_build_object('booking', jsonb_build_object(
      'rejected_slot_rerequest', coalesce(v_booking ->> 'rejected_slot_rerequest', 'decline'),
      'resource', v_booking ->> 'resource',
      'local_times', v_booking -> 'local_times',
      'templates', v_templates));
  end if;

  -- Gallery: expiry and reminder window.
  if v_caps ? 'gallery' then
    v_gallery := v_caps -> 'gallery';
    if (v_gallery ->> 'expiry_days') !~ '^[0-9]{1,2}$' or (v_gallery ->> 'expiry_days')::int not between 1 and 30
       or (v_gallery ->> 'reminder_hours') !~ '^[0-9]{1,3}$' or (v_gallery ->> 'reminder_hours')::int not between 1 and 168 then
      raise exception 'gallery needs expiry_days 1 to 30 and reminder_hours 1 to 168' using errcode = '22023';
    end if;
    v_clean_caps := v_clean_caps || jsonb_build_object('gallery', jsonb_build_object(
      'expiry_days', (v_gallery ->> 'expiry_days')::int, 'reminder_hours', (v_gallery ->> 'reminder_hours')::int));
  end if;

  -- Recruitment: the name of the default template only.
  if v_caps ? 'recruitment' then
    v_clean_caps := v_clean_caps || jsonb_build_object('recruitment', jsonb_strip_nulls(jsonb_build_object(
      'default_template', left(v_caps -> 'recruitment' ->> 'default_template', 80))));
  end if;

  -- Capabilities without a whitelist above keep an empty config.
  for v_key in select jsonb_object_keys(v_caps) loop
    if not v_clean_caps ? v_key then
      v_clean_caps := v_clean_caps || jsonb_build_object(v_key, '{}'::jsonb);
    end if;
  end loop;

  -- Contacts are never taken from the caller; table checks validate the rest.
  return jsonb_build_object(
    'slug', p_def ->> 'slug', 'name', p_def ->> 'name', 'industry', p_def ->> 'industry',
    'timezone', p_def ->> 'timezone', 'locale', coalesce(p_def ->> 'locale', 'en'),
    'brand', jsonb_build_object('color', lower(p_def -> 'brand' ->> 'color'), 'initials', p_def -> 'brand' ->> 'initials'),
    'phone_number_id', p_def ->> 'phone_number_id', 'display_phone', p_def ->> 'display_phone',
    'capabilities', v_clean_caps);
end;
$$;

create function public.onboard_tenant(p_def jsonb) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_uid uuid := auth.uid();
  v_sandbox uuid := app.owned_sandbox();
  v_def jsonb;
  v_tenant_id uuid;
  v_count integer;
begin
  if v_uid is null or v_sandbox is null then
    raise exception 'only a demo visitor can add a business to their own sandbox' using errcode = '42501';
  end if;
  perform app.hit_rate_limit('onboard:' || v_sandbox, 10, interval '1 minute');

  select count(*) into v_count from public.tenants where sandbox_id = v_sandbox;
  if v_count >= jsonb_array_length(app.demo_business_definitions()) + 3 then
    raise exception 'this demo sandbox already has three added businesses' using errcode = 'MO010';
  end if;

  v_def := app.clean_business_definition(p_def);
  v_tenant_id := app.create_tenant(v_sandbox, v_uid, v_def);
  perform app.audit(v_sandbox, v_tenant_id, v_uid::text, 'tenant.onboarded', 'tenant', v_tenant_id,
                    jsonb_build_object('capabilities', (select jsonb_agg(k order by k) from jsonb_object_keys(v_def -> 'capabilities') k)));

  return jsonb_build_object('tenant_id', v_tenant_id, 'slug', v_def ->> 'slug', 'definition', v_def);
end;
$$;

-- ---------------------------------------------------------------------------
-- Configuration fingerprint per business. Runs as the caller, so RLS decides which
-- businesses it can see. jsonb text output is canonical (sorted keys), so the hash
-- changes only when the configuration does.
-- ---------------------------------------------------------------------------
create function public.tenant_config_hashes()
returns table (tenant_id uuid, slug text, config jsonb, config_hash text)
language sql stable security invoker
set search_path = ''
as $$
  with cfg as (
    select t.id, t.slug, jsonb_build_object(
      'tenant', jsonb_build_object('slug', t.slug, 'name', t.name, 'industry', t.industry,
                                   'timezone', t.timezone, 'locale', t.locale, 'brand', t.brand),
      'channels', coalesce((select jsonb_agg(jsonb_build_object('phone_number_id', c.phone_number_id,
                                                                'display_phone', c.display_phone)
                                             order by c.phone_number_id)
                            from public.channels c where c.tenant_id = t.id), '[]'),
      'capabilities', coalesce((select jsonb_object_agg(tc.capability_key,
                                                        jsonb_build_object('enabled', tc.enabled, 'config', tc.config))
                                from public.tenant_capabilities tc where tc.tenant_id = t.id), '{}')) as config
    from public.tenants t
  )
  select id, slug, config, encode(extensions.digest(config::text, 'sha256'), 'hex')
  from cfg order by slug;
$$;

revoke execute on function app.create_tenant(uuid, uuid, jsonb), app.clean_business_definition(jsonb)
  from public, anon, authenticated;
revoke execute on function public.onboard_tenant(jsonb), public.tenant_config_hashes() from public, anon;
grant execute on function public.onboard_tenant(jsonb), public.tenant_config_hashes() to authenticated;
