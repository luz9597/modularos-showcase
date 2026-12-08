-- Messaging: channels, contacts, conversations, messages, routing log, and the single
-- ingestion core shared by the real webhook and the simulator.

create table public.channels (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  sandbox_id uuid not null,
  provider text not null default 'whatsapp' check (provider = 'whatsapp'),
  phone_number_id text not null check (phone_number_id ~ '^[0-9]{6,20}$'),
  display_phone text not null,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  -- Destination resolution key. Scoped to a sandbox so visitor copies never collide.
  unique (sandbox_id, phone_number_id),
  foreign key (tenant_id, sandbox_id) references public.tenants (id, sandbox_id) on delete cascade
);

create table public.contacts (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  wa_id text not null check (wa_id ~ '^[0-9]{6,20}$'),
  name text,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  -- The same phone writing to two businesses is two separate contacts.
  unique (tenant_id, wa_id)
);

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  contact_id uuid not null,
  channel_id uuid not null,
  created_at timestamptz not null default now(),
  last_message_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, contact_id, channel_id),
  foreign key (tenant_id) references public.tenants (id) on delete cascade,
  foreign key (tenant_id, contact_id) references public.contacts (tenant_id, id) on delete cascade,
  foreign key (tenant_id, channel_id) references public.channels (tenant_id, id) on delete cascade
);
create index conversations_tenant_last on public.conversations (tenant_id, last_message_at desc);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  conversation_id uuid not null,
  channel_id uuid not null,
  direction text not null check (direction in ('inbound', 'outbound')),
  provider_message_id text not null check (length(provider_message_id) between 4 and 200),
  kind text not null check (kind in ('text', 'button_reply')),
  body text not null default '',
  reply_id text,
  payload jsonb not null default '{}',
  provider_timestamp timestamptz,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  -- Provider retry deduplication key.
  unique (channel_id, provider_message_id),
  foreign key (tenant_id) references public.tenants (id) on delete cascade,
  foreign key (tenant_id, conversation_id) references public.conversations (tenant_id, id) on delete cascade,
  foreign key (tenant_id, channel_id) references public.channels (tenant_id, id) on delete cascade
);
create index messages_conversation_created on public.messages (conversation_id, created_at);

create trigger messages_append_only
  before update or delete on public.messages
  for each row execute function app.reject_mutation();
create trigger messages_no_truncate
  before truncate on public.messages
  for each statement execute function app.reject_mutation();

create table public.routing_events (
  id bigint generated always as identity primary key,
  sandbox_id uuid references public.sandboxes (id) on delete cascade,
  source text not null check (source in ('provider', 'simulator')),
  phone_number_id text,
  provider_message_id text,
  decision text not null check (decision in (
    'routed', 'duplicate', 'rejected_unknown_destination', 'rejected_invalid_payload', 'rejected_signature')),
  tenant_id uuid references public.tenants (id) on delete cascade,
  message_id uuid references public.messages (id) on delete cascade,
  detail jsonb not null default '{}',
  created_at timestamptz not null default now()
);
create index routing_events_sandbox_created on public.routing_events (sandbox_id, created_at desc);

create trigger routing_events_append_only
  before update or delete on public.routing_events
  for each row execute function app.reject_mutation();
create trigger routing_events_no_truncate
  before truncate on public.routing_events
  for each statement execute function app.reject_mutation();

-- ---------------------------------------------------------------------------
-- Ingestion core. p_msg is the normalized message produced by the shared parser:
-- { phone_number_id, wamid, from, profile_name?, timestamp?, type: 'text'|'button_reply',
--   text?, reply_id?, reply_title? }
-- The destination comes from phone_number_id only. There is no default tenant.
-- ---------------------------------------------------------------------------

create function app.ingest_inbound(p_sandbox_id uuid, p_source text, p_msg jsonb) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_channel public.channels;
  v_contact_id uuid;
  v_conversation_id uuid;
  v_message_id uuid;
  v_phone text := p_msg ->> 'phone_number_id';
  v_wamid text := p_msg ->> 'wamid';
  v_from text := p_msg ->> 'from';
  v_type text := p_msg ->> 'type';
  v_body text;
  v_ts timestamptz;
begin
  if p_sandbox_id is null then
    raise exception 'ingest requires a sandbox scope' using errcode = '22023';
  end if;

  if v_phone is null or v_wamid is null or v_from is null
     or v_type not in ('text', 'button_reply')
     or v_phone !~ '^[0-9]{6,20}$' or v_from !~ '^[0-9]{6,20}$' then
    insert into public.routing_events (sandbox_id, source, phone_number_id, provider_message_id, decision, detail)
    values (p_sandbox_id, p_source, left(v_phone, 40), left(v_wamid, 200), 'rejected_invalid_payload',
            jsonb_build_object('reason', 'missing or malformed field'));
    return jsonb_build_object('decision', 'rejected_invalid_payload');
  end if;

  select * into v_channel from public.channels c
  where c.sandbox_id = p_sandbox_id and c.phone_number_id = v_phone;

  if not found then
    insert into public.routing_events (sandbox_id, source, phone_number_id, provider_message_id, decision, detail)
    values (p_sandbox_id, p_source, v_phone, v_wamid, 'rejected_unknown_destination',
            jsonb_build_object('reason', 'no channel registered for this phone_number_id'));
    return jsonb_build_object('decision', 'rejected_unknown_destination', 'phone_number_id', v_phone);
  end if;

  insert into public.contacts as c (tenant_id, wa_id, name)
  values (v_channel.tenant_id, v_from, nullif(left(p_msg ->> 'profile_name', 80), ''))
  on conflict (tenant_id, wa_id) do update set name = coalesce(excluded.name, c.name)
  returning id into v_contact_id;

  insert into public.conversations as cv (tenant_id, contact_id, channel_id)
  values (v_channel.tenant_id, v_contact_id, v_channel.id)
  on conflict (tenant_id, contact_id, channel_id) do update set last_message_at = now()
  returning id into v_conversation_id;

  v_body := left(coalesce(p_msg ->> 'text', p_msg ->> 'reply_title', ''), 4096);
  v_ts := case when (p_msg ->> 'timestamp') ~ '^[0-9]{1,12}$'
               then to_timestamp((p_msg ->> 'timestamp')::bigint) end;

  insert into public.messages (tenant_id, conversation_id, channel_id, direction, provider_message_id,
                               kind, body, reply_id, payload, provider_timestamp)
  values (v_channel.tenant_id, v_conversation_id, v_channel.id, 'inbound', v_wamid,
          v_type, v_body, left(p_msg ->> 'reply_id', 200), p_msg, v_ts)
  on conflict (channel_id, provider_message_id) do nothing
  returning id into v_message_id;

  if v_message_id is null then
    select m.id into v_message_id from public.messages m
    where m.channel_id = v_channel.id and m.provider_message_id = v_wamid;
    insert into public.routing_events (sandbox_id, source, phone_number_id, provider_message_id, decision,
                                       tenant_id, message_id, detail)
    values (p_sandbox_id, p_source, v_phone, v_wamid, 'duplicate', v_channel.tenant_id, v_message_id,
            jsonb_build_object('reason', 'provider message id already processed for this channel'));
    return jsonb_build_object('decision', 'duplicate', 'tenant_id', v_channel.tenant_id,
                              'message_id', v_message_id);
  end if;

  insert into public.routing_events (sandbox_id, source, phone_number_id, provider_message_id, decision,
                                     tenant_id, message_id)
  values (p_sandbox_id, p_source, v_phone, v_wamid, 'routed', v_channel.tenant_id, v_message_id);

  return jsonb_build_object(
    'decision', 'routed',
    'tenant_id', v_channel.tenant_id,
    'channel_id', v_channel.id,
    'contact_id', v_contact_id,
    'conversation_id', v_conversation_id,
    'message_id', v_message_id);
end;
$$;

-- Real provider path: the Edge Function has already verified the HMAC signature.
-- Only the service role may call it; it always routes inside the reference sandbox.
create function public.ingest_provider_message(p_msg jsonb) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_sandbox uuid;
begin
  select s.id into v_sandbox from public.sandboxes s where s.kind = 'reference';
  return app.ingest_inbound(v_sandbox, 'provider', p_msg);
end;
$$;

-- Records a webhook the Edge Function refused before parsing (bad signature or body).
create function public.record_provider_rejection(p_decision text, p_detail jsonb) returns void
language sql security definer
set search_path = ''
as $$
  insert into public.routing_events (sandbox_id, source, decision, detail)
  select s.id, 'provider', p_decision, coalesce(p_detail, '{}')
  from public.sandboxes s where s.kind = 'reference'
    and p_decision in ('rejected_signature', 'rejected_invalid_payload');
$$;

-- Simulator path: the sandbox comes from the caller's JWT, never from the request.
create function public.simulate_inbound(p_msg jsonb) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_sandbox uuid := app.current_sandbox();
  v_count integer;
begin
  if v_sandbox is null then
    raise exception 'no demo sandbox for this session' using errcode = '42501';
  end if;
  perform app.hit_rate_limit('simulate:' || v_sandbox, 60, interval '1 minute');

  select count(*) into v_count from public.messages m
  join public.tenants t on t.id = m.tenant_id where t.sandbox_id = v_sandbox;
  if v_count >= 500 then
    raise exception 'demo sandbox message limit reached' using errcode = 'MO010';
  end if;

  return app.ingest_inbound(v_sandbox, 'simulator', p_msg);
end;
$$;

-- ---------------------------------------------------------------------------
-- RLS and privileges
-- ---------------------------------------------------------------------------

alter table public.channels enable row level security;
alter table public.contacts enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.routing_events enable row level security;

create policy channels_select_member on public.channels
  for select to authenticated using (tenant_id in (select app.member_tenant_ids()));
create policy contacts_select_member on public.contacts
  for select to authenticated using (tenant_id in (select app.member_tenant_ids()));
create policy conversations_select_member on public.conversations
  for select to authenticated using (tenant_id in (select app.member_tenant_ids()));
create policy messages_select_member on public.messages
  for select to authenticated using (tenant_id in (select app.member_tenant_ids()));
-- Routed decisions belong to their business. Refusals that never reached a business
-- (unknown number, bad payload) are visible only to the sandbox owner.
create policy routing_events_select_member on public.routing_events
  for select to authenticated using (
    tenant_id in (select app.member_tenant_ids())
    or (tenant_id is null and sandbox_id = (select app.owned_sandbox())));

revoke all on public.channels, public.contacts, public.conversations, public.messages,
  public.routing_events from anon, authenticated;
grant select on public.channels, public.contacts, public.conversations, public.messages,
  public.routing_events to authenticated;

revoke execute on function app.ingest_inbound(uuid, text, jsonb) from public, anon, authenticated;
revoke execute on function public.ingest_provider_message(jsonb), public.record_provider_rejection(text, jsonb)
  from public, anon, authenticated;
grant execute on function public.ingest_provider_message(jsonb), public.record_provider_rejection(text, jsonb)
  to service_role;
revoke execute on function public.simulate_inbound(jsonb) from public, anon;
grant execute on function public.simulate_inbound(jsonb) to authenticated;
