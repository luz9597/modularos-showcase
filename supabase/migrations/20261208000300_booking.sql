-- Booking: slots, requests, rejections, offers, outbox, appointments, AI decision audit.
--
-- Invariant: within one booking request, once a rejection of slot S is committed, the
-- system never creates a new offer for S and never submits a message proposing S.
-- Enforced by: candidate filtering (quality), the checks in apply_decision, a trigger on
-- booking_offers, and claim_outbound re-checking under the same row lock that
-- record_rejection takes. The model only ever returns a code and an intent; all
-- customer-facing text is rendered here from tenant templates.

create table public.slots (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  code text not null check (code ~ '^S-[A-Z2-9]{5}$'),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  resource_label text not null,
  status text not null default 'open' check (status in ('open', 'booked', 'withdrawn')),
  unique (tenant_id, id),
  unique (tenant_id, code),
  check (ends_at > starts_at)
);
create index slots_tenant_start on public.slots (tenant_id, starts_at);

create table public.booking_requests (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  conversation_id uuid not null,
  contact_id uuid not null,
  status text not null default 'open'
    check (status in ('open', 'offered', 'confirmed', 'exhausted', 'handed_off', 'cancelled')),
  state_version integer not null default 1,
  current_offer_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id) references public.tenants (id) on delete cascade,
  foreign key (tenant_id, conversation_id) references public.conversations (tenant_id, id) on delete cascade,
  foreign key (tenant_id, contact_id) references public.contacts (tenant_id, id) on delete cascade
);
create unique index booking_requests_one_active
  on public.booking_requests (conversation_id) where status in ('open', 'offered');

create table public.booking_rejections (
  booking_request_id uuid not null,
  slot_id uuid not null,
  tenant_id uuid not null,
  source_message_id uuid,
  via text not null check (via in ('button', 'model', 'staff', 'lab')),
  after_submission boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (booking_request_id, slot_id),
  foreign key (tenant_id, booking_request_id) references public.booking_requests (tenant_id, id) on delete cascade,
  foreign key (tenant_id, slot_id) references public.slots (tenant_id, id) on delete cascade,
  foreign key (tenant_id, source_message_id) references public.messages (tenant_id, id) on delete cascade
);

create trigger booking_rejections_append_only
  before update or delete on public.booking_rejections
  for each row execute function app.reject_mutation();
create trigger booking_rejections_no_truncate
  before truncate on public.booking_rejections
  for each statement execute function app.reject_mutation();

create table public.booking_offers (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  booking_request_id uuid not null,
  slot_id uuid not null,
  status text not null default 'queued'
    check (status in ('queued', 'submitted', 'superseded', 'cancelled', 'accepted')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, booking_request_id) references public.booking_requests (tenant_id, id) on delete cascade,
  foreign key (tenant_id, slot_id) references public.slots (tenant_id, id) on delete cascade
);
create index booking_offers_request on public.booking_offers (booking_request_id);

alter table public.booking_requests
  add foreign key (tenant_id, current_offer_id) references public.booking_offers (tenant_id, id);

-- Independent layer: no offer row can exist for a rejected (request, slot) pair,
-- whatever code path or role inserts it. SQLSTATE MO003.
create function app.offer_respects_rejections() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'UPDATE' and (new.booking_request_id, new.slot_id, new.tenant_id)
       is distinct from (old.booking_request_id, old.slot_id, old.tenant_id) then
    raise exception 'offer request, slot and tenant are immutable' using errcode = 'MO001';
  end if;
  if exists (
    select 1 from public.booking_rejections r
    where r.booking_request_id = new.booking_request_id and r.slot_id = new.slot_id
  ) and new.status in ('queued', 'submitted', 'accepted') then
    raise exception 'slot was rejected in this booking request' using errcode = 'MO003';
  end if;
  return new;
end;
$$;

create trigger booking_offers_respect_rejections
  before insert or update on public.booking_offers
  for each row execute function app.offer_respects_rejections();

create table public.outbound_messages (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  conversation_id uuid not null,
  booking_offer_id uuid,
  template_key text not null,
  body text not null,
  buttons jsonb not null default '[]' check (jsonb_typeof(buttons) = 'array'),
  status text not null default 'queued'
    check (status in ('queued', 'submitting', 'submitted', 'cancelled', 'failed')),
  status_reason text,
  provider_message_id text,
  created_at timestamptz not null default now(),
  claimed_at timestamptz,
  submitted_at timestamptz,
  unique (tenant_id, id),
  foreign key (tenant_id, conversation_id) references public.conversations (tenant_id, id) on delete cascade,
  foreign key (tenant_id, booking_offer_id) references public.booking_offers (tenant_id, id) on delete cascade
);
create index outbound_messages_offer on public.outbound_messages (booking_offer_id);

create table public.appointments (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  slot_id uuid not null unique,
  booking_request_id uuid not null,
  contact_id uuid not null,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  foreign key (tenant_id, slot_id) references public.slots (tenant_id, id) on delete cascade,
  foreign key (tenant_id, booking_request_id) references public.booking_requests (tenant_id, id) on delete cascade,
  foreign key (tenant_id, contact_id) references public.contacts (tenant_id, id) on delete cascade
);

-- One row per inbound message that reached the booking flow: the idempotency record.
create table public.booking_turns (
  message_id uuid primary key,
  tenant_id uuid not null,
  booking_request_id uuid not null,
  status text not null check (status in ('prepared', 'decided')),
  customer_event jsonb not null,
  prepared_version integer not null,
  result jsonb,
  created_at timestamptz not null default now(),
  foreign key (tenant_id, message_id) references public.messages (tenant_id, id) on delete cascade,
  foreign key (tenant_id, booking_request_id) references public.booking_requests (tenant_id, id) on delete cascade
);

create table public.ai_decisions (
  id bigint generated always as identity primary key,
  tenant_id uuid not null,
  booking_request_id uuid not null,
  trigger_message_id uuid not null,
  attempt smallint not null check (attempt in (1, 2)),
  mode text not null check (mode in ('live', 'simulated', 'injected')),
  model text,
  candidates jsonb not null,
  raw_output jsonb,
  customer_intent text,
  intent text,
  slot_code text,
  validation jsonb not null,
  outcome text not null,
  outbound_message_id uuid,
  created_at timestamptz not null default now(),
  unique (trigger_message_id, attempt),
  foreign key (tenant_id, booking_request_id) references public.booking_requests (tenant_id, id) on delete cascade,
  foreign key (tenant_id, trigger_message_id) references public.messages (tenant_id, id) on delete cascade
);

create trigger ai_decisions_append_only
  before update or delete on public.ai_decisions
  for each row execute function app.reject_mutation();
create trigger ai_decisions_no_truncate
  before truncate on public.ai_decisions
  for each statement execute function app.reject_mutation();

-- ---------------------------------------------------------------------------
-- Config and rendering
-- ---------------------------------------------------------------------------

create function app.booking_config(p_tenant_id uuid) returns jsonb
language sql stable security definer
set search_path = ''
as $$
  with defaults as (
    select jsonb_build_object(
      'rejected_slot_rerequest', 'decline',
      'templates', jsonb_build_object(
        'offer', 'Would {time} work for you?',
        'rerequest_declined', 'That time is no longer offered in this request. Would {time} work instead?',
        'no_slots', 'There are no open times left right now. A team member will contact you.',
        'clarify', 'Which day or time of day suits you best?',
        'handoff', 'A team member will take it from here.',
        'confirm_prompt', 'To book {time}, please tap Confirm.',
        'confirmed', 'You are booked for {time}. See you then.',
        'slot_taken', 'That time was just taken. Would {time} work instead?')) as d
  )
  select d.d || coalesce(tc.config, '{}')
         || jsonb_build_object('templates', (d.d -> 'templates') || coalesce(tc.config -> 'templates', '{}'))
  from defaults d
  left join public.tenant_capabilities tc
    on tc.tenant_id = p_tenant_id and tc.capability_key = 'booking';
$$;

create function app.slot_label(p_slot public.slots) returns text
language sql stable
set search_path = ''
as $$
  select pg_catalog.to_char(p_slot.starts_at at time zone t.timezone, 'FMDy FMDD Mon, HH24:MI')
  from public.tenants t where t.id = p_slot.tenant_id;
$$;

create function app.render(p_tenant_id uuid, p_key text, p_slot public.slots) returns text
language sql stable security definer
set search_path = ''
as $$
  select replace(replace(app.booking_config(p_tenant_id) -> 'templates' ->> p_key,
                 '{time}', coalesce(app.slot_label(p_slot), '')),
                 '{resource}', coalesce(p_slot.resource_label, ''));
$$;

-- ---------------------------------------------------------------------------
-- Core operations. Callers must already hold the booking request row lock.
-- ---------------------------------------------------------------------------

create function app.eligible_slots(p_request public.booking_requests) returns setof public.slots
language sql stable security definer
set search_path = ''
as $$
  select s.* from public.slots s
  where s.tenant_id = p_request.tenant_id
    and s.status = 'open'
    and s.starts_at > now()
    and not exists (select 1 from public.booking_rejections r
                    where r.booking_request_id = p_request.id and r.slot_id = s.id)
    and not exists (select 1 from public.booking_offers o
                    where o.id = p_request.current_offer_id and o.slot_id = s.id)
  order by s.starts_at
  limit 12;
$$;

create function app.queue_outbound(
  p_request public.booking_requests, p_template text, p_slot public.slots, p_offer_id uuid, p_with_buttons boolean
) returns public.outbound_messages
language plpgsql security definer
set search_path = ''
as $$
declare
  v_out public.outbound_messages;
begin
  insert into public.outbound_messages (tenant_id, conversation_id, booking_offer_id, template_key, body, buttons)
  values (p_request.tenant_id, p_request.conversation_id, p_offer_id, p_template,
          app.render(p_request.tenant_id, p_template, p_slot),
          case when p_with_buttons and p_offer_id is not null then jsonb_build_array(
            jsonb_build_object('id', 'offer:' || p_offer_id || ':accept', 'title', 'Confirm'),
            jsonb_build_object('id', 'offer:' || p_offer_id || ':reject', 'title', 'Another time'))
          else '[]'::jsonb end)
  returning * into v_out;
  return v_out;
end;
$$;

create function app.record_rejection_locked(
  p_request public.booking_requests, p_slot_id uuid, p_message_id uuid, p_via text
) returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  v_after boolean;
  v_inserted boolean;
begin
  select exists (
    select 1 from public.outbound_messages om
    join public.booking_offers o on o.id = om.booking_offer_id
    where o.booking_request_id = p_request.id and o.slot_id = p_slot_id
      and om.status in ('submitting', 'submitted')
  ) into v_after;

  insert into public.booking_rejections (booking_request_id, slot_id, tenant_id, source_message_id, via, after_submission)
  values (p_request.id, p_slot_id, p_request.tenant_id, p_message_id, p_via, v_after)
  on conflict do nothing;
  v_inserted := found;

  update public.outbound_messages om set status = 'cancelled', status_reason = 'slot rejected before submission'
  from public.booking_offers o
  where om.booking_offer_id = o.id and o.booking_request_id = p_request.id and o.slot_id = p_slot_id
    and om.status = 'queued';

  update public.booking_offers o set status = 'superseded', updated_at = now()
  where o.booking_request_id = p_request.id and o.slot_id = p_slot_id and o.status in ('queued', 'submitted');

  update public.booking_requests r
  set state_version = r.state_version + 1, updated_at = now(),
      current_offer_id = case when r.current_offer_id in (
        select o.id from public.booking_offers o
        where o.booking_request_id = p_request.id and o.slot_id = p_slot_id) then null else r.current_offer_id end,
      status = case when r.status = 'offered' and r.current_offer_id in (
        select o.id from public.booking_offers o
        where o.booking_request_id = p_request.id and o.slot_id = p_slot_id) then 'open' else r.status end
  where r.id = p_request.id;

  return v_inserted;
end;
$$;

create function app.create_offer_locked(
  p_request public.booking_requests, p_slot public.slots, p_template text
) returns public.outbound_messages
language plpgsql security definer
set search_path = ''
as $$
declare
  v_offer_id uuid;
begin
  -- Supersede whatever was offered before; only one live offer per request.
  update public.booking_offers o set status = 'superseded', updated_at = now()
  where o.booking_request_id = p_request.id and o.status in ('queued', 'submitted');
  update public.outbound_messages om set status = 'cancelled', status_reason = 'superseded by a newer offer'
  from public.booking_offers o
  where om.booking_offer_id = o.id and o.booking_request_id = p_request.id and om.status = 'queued';

  insert into public.booking_offers (tenant_id, booking_request_id, slot_id)
  values (p_request.tenant_id, p_request.id, p_slot.id)
  returning id into v_offer_id;

  update public.booking_requests r
  set current_offer_id = v_offer_id, status = 'offered', state_version = r.state_version + 1, updated_at = now()
  where r.id = p_request.id;

  return app.queue_outbound(p_request, p_template, p_slot, v_offer_id, true);
end;
$$;

-- Picks the next slot without the model: earliest eligible. Used after a blocked or
-- invalid model output so the customer still gets a valid answer.
create function app.fallback_reply(p_request public.booking_requests, p_template text)
returns table (outcome text, outbound public.outbound_messages)
language plpgsql security definer
set search_path = ''
as $$
declare
  v_slot public.slots;
  v_req public.booking_requests;
begin
  select * into v_req from public.booking_requests where id = p_request.id;
  select * into v_slot from app.eligible_slots(v_req) limit 1;
  if v_slot.id is null then
    update public.booking_requests r set status = 'exhausted', current_offer_id = null,
      state_version = r.state_version + 1, updated_at = now() where r.id = v_req.id;
    return query select 'no_slots_left'::text, app.queue_outbound(v_req, 'no_slots', null, null, false);
  else
    return query select 'fallback_offer'::text, app.create_offer_locked(v_req, v_slot, p_template);
  end if;
end;
$$;

create function app.turn_context(p_req public.booking_requests, p_event jsonb) returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_candidates jsonb;
  v_rejected jsonb;
begin
  select coalesce(jsonb_agg(jsonb_build_object('code', s.code, 'starts_at', s.starts_at,
           'label', app.slot_label(s), 'resource', s.resource_label) order by s.starts_at), '[]')
  into v_candidates from app.eligible_slots(p_req) s;

  select coalesce(jsonb_agg(jsonb_build_object('code', s.code, 'label', app.slot_label(s),
           'after_submission', r.after_submission) order by r.created_at), '[]')
  into v_rejected
  from public.booking_rejections r join public.slots s on s.id = r.slot_id
  where r.booking_request_id = p_req.id;

  return jsonb_build_object(
    'status', 'needs_decision',
    'request_id', p_req.id,
    'tenant_id', p_req.tenant_id,
    'state_version', p_req.state_version,
    'customer_event', p_event,
    'current_offer', (select jsonb_build_object('code', s.code, 'label', app.slot_label(s))
                      from public.booking_offers o join public.slots s on s.id = o.slot_id
                      where o.id = p_req.current_offer_id),
    'candidates', v_candidates,
    'rejected', v_rejected,
    'policy', jsonb_build_object('rejected_slot_rerequest',
                                 app.booking_config(p_req.tenant_id) ->> 'rejected_slot_rerequest'));
end;
$$;

-- ---------------------------------------------------------------------------
-- Turn API, called by Edge Functions with the service role only.
-- ---------------------------------------------------------------------------

create function public.booking_prepare_turn(p_message_id uuid) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_msg public.messages;
  v_req public.booking_requests;
  v_turn public.booking_turns;
  v_offer public.booking_offers;
  v_slot public.slots;
  v_event jsonb;
  v_m text[];
  v_out public.outbound_messages;
begin
  select * into v_msg from public.messages where id = p_message_id and direction = 'inbound';
  if not found then
    raise exception 'unknown inbound message' using errcode = '22023';
  end if;

  if not exists (select 1 from public.tenant_capabilities tc
                 where tc.tenant_id = v_msg.tenant_id and tc.capability_key = 'booking' and tc.enabled) then
    return jsonb_build_object('status', 'booking_disabled');
  end if;

  select * into v_turn from public.booking_turns where message_id = p_message_id;
  if found then
    return jsonb_build_object('status', 'already_processed', 'turn', to_jsonb(v_turn));
  end if;

  insert into public.booking_requests (tenant_id, conversation_id, contact_id)
  select v_msg.tenant_id, c.id, c.contact_id from public.conversations c where c.id = v_msg.conversation_id
  on conflict (conversation_id) where status in ('open', 'offered') do nothing;

  select * into v_req from public.booking_requests
  where conversation_id = v_msg.conversation_id and status in ('open', 'offered')
  for update;

  -- Concurrent duplicate delivery of the same message: the first one wins.
  select * into v_turn from public.booking_turns where message_id = p_message_id;
  if found then
    return jsonb_build_object('status', 'already_processed', 'turn', to_jsonb(v_turn));
  end if;

  v_event := jsonb_build_object('type', 'text', 'text', v_msg.body);

  if v_msg.kind = 'button_reply' then
    v_m := regexp_match(coalesce(v_msg.reply_id, ''),
      '^offer:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):(accept|reject)$');
    if v_m is not null then
      select * into v_offer from public.booking_offers
      where id = v_m[1]::uuid and booking_request_id = v_req.id;
      if not found or v_offer.id is distinct from v_req.current_offer_id then
        v_event := jsonb_build_object('type', 'stale_button', 'detail', 'button belongs to an offer that is no longer current');
      elsif v_m[2] = 'reject' then
        perform app.record_rejection_locked(v_req, v_offer.slot_id, v_msg.id, 'button');
        select * into v_slot from public.slots where id = v_offer.slot_id;
        v_event := jsonb_build_object('type', 'button_reject', 'slot_code', v_slot.code);
      else
        select * into v_slot from public.slots where id = v_offer.slot_id for update;
        if v_slot.status = 'open' and v_slot.starts_at > now() then
          insert into public.appointments (tenant_id, slot_id, booking_request_id, contact_id)
          values (v_req.tenant_id, v_slot.id, v_req.id, v_req.contact_id);
          update public.slots set status = 'booked' where id = v_slot.id;
          update public.booking_offers set status = 'accepted', updated_at = now() where id = v_offer.id;
          update public.booking_requests r set status = 'confirmed', state_version = r.state_version + 1,
            updated_at = now() where r.id = v_req.id;
          v_out := app.queue_outbound(v_req, 'confirmed', v_slot, null, false);
          insert into public.booking_turns (message_id, tenant_id, booking_request_id, status, customer_event,
                                            prepared_version, result)
          values (v_msg.id, v_req.tenant_id, v_req.id, 'decided',
                  jsonb_build_object('type', 'button_accept', 'slot_code', v_slot.code), v_req.state_version,
                  jsonb_build_object('outcome', 'confirmed', 'outbound_message_id', v_out.id));
          return jsonb_build_object('status', 'decided', 'outcome', 'confirmed', 'request_id', v_req.id,
                                    'outbound', to_jsonb(v_out));
        end if;
        v_event := jsonb_build_object('type', 'accept_failed', 'slot_code', v_slot.code,
                                      'detail', 'slot no longer available');
      end if;
    end if;
  end if;

  select * into v_req from public.booking_requests where id = v_req.id;

  insert into public.booking_turns (message_id, tenant_id, booking_request_id, status, customer_event, prepared_version)
  values (v_msg.id, v_req.tenant_id, v_req.id, 'prepared', v_event, v_req.state_version);

  return app.turn_context(v_req, v_event);
end;
$$;

-- Recomputes candidates for a prepared turn after a stale-state refusal.
create function public.booking_refresh_turn(p_message_id uuid) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_turn public.booking_turns;
  v_req public.booking_requests;
begin
  select * into v_turn from public.booking_turns where message_id = p_message_id;
  if not found or v_turn.status <> 'prepared' then
    return jsonb_build_object('status', 'not_refreshable');
  end if;
  select * into v_req from public.booking_requests where id = v_turn.booking_request_id for update;
  if v_req.status not in ('open', 'offered') then
    return jsonb_build_object('status', 'request_closed', 'request_status', v_req.status);
  end if;
  update public.booking_turns set prepared_version = v_req.state_version where message_id = p_message_id;
  return app.turn_context(v_req, v_turn.customer_event);
end;
$$;

create function public.booking_apply_decision(
  p_message_id uuid, p_attempt integer, p_expected_version integer,
  p_mode text, p_model text, p_candidates jsonb, p_raw_output jsonb
) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_turn public.booking_turns;
  v_req public.booking_requests;
  v_existing public.ai_decisions;
  v_checks jsonb := '[]';
  v_customer_intent text;
  v_intent text;
  v_code text;
  v_slot public.slots;
  v_current_slot public.slots;
  v_out public.outbound_messages;
  v_outcome text;
  v_blocked text;
  v_cfg jsonb;
  v_decision_id bigint;
  v_valid_shape boolean;
  v_fb record;
begin
  if p_mode not in ('live', 'simulated', 'injected') or p_attempt not in (1, 2) then
    raise exception 'invalid mode or attempt' using errcode = '22023';
  end if;

  select * into v_turn from public.booking_turns where message_id = p_message_id;
  if not found then
    raise exception 'turn was not prepared' using errcode = '22023';
  end if;

  select * into v_req from public.booking_requests where id = v_turn.booking_request_id for update;

  select * into v_existing from public.ai_decisions
  where trigger_message_id = p_message_id and attempt = p_attempt;
  if found then
    return jsonb_build_object('outcome', v_existing.outcome, 'idempotent_replay', true,
                              'decision_id', v_existing.id, 'validation', v_existing.validation);
  end if;
  if v_turn.status = 'decided' then
    return jsonb_build_object('outcome', 'already_decided', 'idempotent_replay', true, 'result', v_turn.result);
  end if;

  -- Check 1: state has not moved since the candidates were computed.
  if v_req.state_version <> p_expected_version or v_req.status not in ('open', 'offered') then
    v_checks := v_checks || jsonb_build_object('check', 'state_version_current', 'result', 'blocked',
      'layer', 'SQL function', 'code', 'MO005',
      'detail', format('expected %s, found %s (%s)', p_expected_version, v_req.state_version, v_req.status));
    insert into public.ai_decisions (tenant_id, booking_request_id, trigger_message_id, attempt, mode, model,
      candidates, raw_output, validation, outcome)
    values (v_req.tenant_id, v_req.id, p_message_id, p_attempt, p_mode, p_model, coalesce(p_candidates, '[]'),
      p_raw_output, v_checks, 'stale_state')
    returning id into v_decision_id;
    return jsonb_build_object('outcome', 'stale_state', 'retry', p_attempt = 1 and v_req.status in ('open', 'offered'),
                              'decision_id', v_decision_id, 'validation', v_checks);
  end if;
  v_checks := v_checks || jsonb_build_object('check', 'state_version_current', 'result', 'pass', 'layer', 'SQL function');

  -- Check 2: output shape.
  v_customer_intent := p_raw_output ->> 'customer_intent';
  v_intent := p_raw_output ->> 'intent';
  v_code := p_raw_output ->> 'slot_code';
  v_valid_shape := jsonb_typeof(p_raw_output) = 'object'
    and v_customer_intent in ('accept_offer', 'reject_offer', 'request_slot', 'other')
    and v_intent in ('propose_slot', 'ask_clarification', 'no_suitable_slot', 'handoff')
    and (v_intent <> 'propose_slot' or (v_code is not null and length(v_code) <= 40));
  v_checks := v_checks || jsonb_build_object('check', 'output_schema',
    'result', case when v_valid_shape then 'pass' else 'blocked' end, 'layer', 'SQL function',
    'code', case when v_valid_shape then null else 'MO011' end);

  v_cfg := app.booking_config(v_req.tenant_id);

  if v_valid_shape and v_customer_intent = 'reject_offer' and v_req.current_offer_id is not null then
    select s.* into v_current_slot from public.booking_offers o join public.slots s on s.id = o.slot_id
    where o.id = v_req.current_offer_id;
    perform app.record_rejection_locked(v_req, v_current_slot.id, p_message_id, 'model');
    v_checks := v_checks || jsonb_build_object('check', 'customer_rejection_recorded', 'result', 'pass',
      'layer', 'SQL function', 'detail', v_current_slot.code);
    select * into v_req from public.booking_requests where id = v_req.id;
  end if;

  if v_valid_shape and v_customer_intent = 'accept_offer' and v_req.current_offer_id is not null then
    select s.* into v_current_slot from public.booking_offers o join public.slots s on s.id = o.slot_id
    where o.id = v_req.current_offer_id;
    v_out := app.queue_outbound(v_req, 'confirm_prompt', v_current_slot, v_req.current_offer_id, true);
    v_outcome := 'confirmation_requested';
    v_checks := v_checks || jsonb_build_object('check', 'free_text_acceptance', 'result', 'pass',
      'layer', 'SQL function', 'detail', 'a booking needs the Confirm button; free text never books');
  elsif v_valid_shape and v_intent = 'propose_slot' then
    -- Check 3: the code resolves inside this tenant only.
    select * into v_slot from public.slots where tenant_id = v_req.tenant_id and code = v_code for share;
    if not found then
      v_blocked := case when exists (select 1 from public.slots where code = v_code)
                        then 'foreign_slot' else 'invented_slot' end;
      v_checks := v_checks || jsonb_build_object('check', 'slot_belongs_to_business', 'result', 'blocked',
        'layer', 'SQL function', 'code', 'MO002', 'detail', v_blocked);
    else
      v_checks := v_checks || jsonb_build_object('check', 'slot_belongs_to_business', 'result', 'pass',
        'layer', 'SQL function');
      -- Check 4: not rejected in this request.
      if exists (select 1 from public.booking_rejections r
                 where r.booking_request_id = v_req.id and r.slot_id = v_slot.id) then
        v_blocked := 'rejected_slot';
        v_checks := v_checks || jsonb_build_object('check', 'slot_not_rejected', 'result', 'blocked',
          'layer', 'SQL function', 'code', 'MO003');
      else
        v_checks := v_checks || jsonb_build_object('check', 'slot_not_rejected', 'result', 'pass',
          'layer', 'SQL function');
        -- Check 5: still open, in the future, and not the offer already on the table.
        if v_slot.status <> 'open' or v_slot.starts_at <= now() then
          v_blocked := 'slot_unavailable';
          v_checks := v_checks || jsonb_build_object('check', 'slot_available', 'result', 'blocked',
            'layer', 'SQL function', 'code', 'MO004', 'detail', v_slot.status);
        elsif exists (select 1 from public.booking_offers o
                      where o.id = v_req.current_offer_id and o.slot_id = v_slot.id) then
          v_blocked := 'already_offered';
          v_checks := v_checks || jsonb_build_object('check', 'slot_available', 'result', 'blocked',
            'layer', 'SQL function', 'code', 'MO004', 'detail', 'already the current offer');
        else
          v_checks := v_checks || jsonb_build_object('check', 'slot_available', 'result', 'pass',
            'layer', 'SQL function');
        end if;
      end if;
    end if;

    if v_blocked is null then
      v_out := app.create_offer_locked(v_req, v_slot, 'offer');
      v_outcome := 'offer_sent';
    elsif v_blocked = 'rejected_slot' and v_customer_intent = 'request_slot'
          and v_cfg ->> 'rejected_slot_rerequest' = 'handoff' then
      update public.booking_requests r set status = 'handed_off', state_version = r.state_version + 1,
        updated_at = now() where r.id = v_req.id;
      v_out := app.queue_outbound(v_req, 'handoff', null, null, false);
      v_outcome := 'handed_off';
    else
      select * into v_fb from app.fallback_reply(v_req,
        case when v_blocked = 'rejected_slot' and v_customer_intent = 'request_slot' then 'rerequest_declined'
             when v_blocked = 'slot_unavailable' then 'slot_taken'
             else 'offer' end);
      v_out := v_fb.outbound;
      v_outcome := v_fb.outcome;
      v_checks := v_checks || jsonb_build_object('check', 'server_fallback', 'result', 'pass',
        'layer', 'SQL function', 'detail', 'earliest eligible slot chosen by the server, not the model');
    end if;
  elsif v_valid_shape and v_intent = 'handoff' then
    update public.booking_requests r set status = 'handed_off', state_version = r.state_version + 1,
      updated_at = now() where r.id = v_req.id;
    v_out := app.queue_outbound(v_req, 'handoff', null, null, false);
    v_outcome := 'handed_off';
  elsif v_valid_shape and not exists (select 1 from app.eligible_slots(v_req)) then
    select * into v_fb from app.fallback_reply(v_req, 'offer');
    v_out := v_fb.outbound;
    v_outcome := v_fb.outcome;
  elsif v_valid_shape then
    v_out := app.queue_outbound(v_req, 'clarify', null, null, false);
    v_outcome := 'clarification_requested';
  else
    select * into v_fb from app.fallback_reply(v_req, 'offer');
    v_out := v_fb.outbound;
    v_outcome := v_fb.outcome;
    v_checks := v_checks || jsonb_build_object('check', 'server_fallback', 'result', 'pass',
      'layer', 'SQL function', 'detail', 'invalid model output replaced by a server decision');
  end if;

  insert into public.ai_decisions (tenant_id, booking_request_id, trigger_message_id, attempt, mode, model,
    candidates, raw_output, customer_intent, intent, slot_code, validation, outcome, outbound_message_id)
  values (v_req.tenant_id, v_req.id, p_message_id, p_attempt, p_mode, p_model, coalesce(p_candidates, '[]'),
    p_raw_output, v_customer_intent, v_intent, v_code, v_checks, v_outcome, v_out.id)
  returning id into v_decision_id;

  update public.booking_turns set status = 'decided',
    result = jsonb_build_object('outcome', v_outcome, 'decision_id', v_decision_id, 'outbound_message_id', v_out.id)
  where message_id = p_message_id;

  return jsonb_build_object('outcome', v_outcome, 'decision_id', v_decision_id, 'validation', v_checks,
                            'blocked', v_blocked, 'outbound', to_jsonb(v_out));
end;
$$;

-- The linearization point. Locks the same booking request row as record_rejection, so
-- either the rejection commits first and this cancels, or this commits first and the
-- message counts as handed to the provider.
create function public.claim_outbound(p_outbound_id uuid) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_out public.outbound_messages;
  v_offer public.booking_offers;
  v_slot public.slots;
  v_reason text;
begin
  select o.* into v_offer from public.outbound_messages om
  join public.booking_offers o on o.id = om.booking_offer_id where om.id = p_outbound_id;
  if v_offer.id is not null then
    perform 1 from public.booking_requests where id = v_offer.booking_request_id for update;
    select * into v_offer from public.booking_offers where id = v_offer.id;
  end if;

  select * into v_out from public.outbound_messages where id = p_outbound_id for update;
  if not found then
    raise exception 'unknown outbound message' using errcode = '22023';
  end if;
  if v_out.status <> 'queued' then
    return jsonb_build_object('status', v_out.status, 'reason', coalesce(v_out.status_reason, 'not queued'));
  end if;

  if v_offer.id is not null then
    select * into v_slot from public.slots where id = v_offer.slot_id;
    if exists (select 1 from public.booking_rejections r
               where r.booking_request_id = v_offer.booking_request_id and r.slot_id = v_offer.slot_id) then
      v_reason := 'slot rejected before submission';
    elsif v_offer.status not in ('queued', 'submitted') then
      v_reason := 'offer is ' || v_offer.status;
    elsif v_slot.status <> 'open' or v_slot.starts_at <= now() then
      v_reason := 'slot no longer available';
    end if;
  end if;

  if v_reason is not null then
    update public.outbound_messages set status = 'cancelled', status_reason = v_reason where id = p_outbound_id;
    return jsonb_build_object('status', 'cancelled', 'reason', v_reason);
  end if;

  update public.outbound_messages set status = 'submitting', claimed_at = now() where id = p_outbound_id;
  return jsonb_build_object('status', 'submitting');
end;
$$;

create function public.mark_outbound_submitted(p_outbound_id uuid, p_provider_message_id text) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_out public.outbound_messages;
  v_channel uuid;
begin
  update public.outbound_messages set status = 'submitted', submitted_at = now(),
    provider_message_id = p_provider_message_id
  where id = p_outbound_id and status = 'submitting'
  returning * into v_out;
  if not found then
    raise exception 'outbound message is not being submitted' using errcode = '22023';
  end if;

  if v_out.booking_offer_id is not null then
    update public.booking_offers set status = 'submitted', updated_at = now()
    where id = v_out.booking_offer_id and status = 'queued';
  end if;

  select c.channel_id into v_channel from public.conversations c where c.id = v_out.conversation_id;
  insert into public.messages (tenant_id, conversation_id, channel_id, direction, provider_message_id, kind,
                               body, payload)
  values (v_out.tenant_id, v_out.conversation_id, v_channel, 'outbound', p_provider_message_id, 'text',
          v_out.body, jsonb_build_object('buttons', v_out.buttons, 'outbound_message_id', v_out.id));
  update public.conversations set last_message_at = now() where id = v_out.conversation_id;

  return jsonb_build_object('status', 'submitted');
end;
$$;

-- Explicit rejection entry point (staff tools, concurrency tests).
create function public.record_rejection(p_request_id uuid, p_slot_id uuid) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_req public.booking_requests;
  v_new boolean;
begin
  select * into v_req from public.booking_requests where id = p_request_id for update;
  if not found then
    raise exception 'unknown booking request' using errcode = '22023';
  end if;
  v_new := app.record_rejection_locked(v_req, p_slot_id, null, 'staff');
  return jsonb_build_object('recorded', v_new,
    'after_submission', (select after_submission from public.booking_rejections
                         where booking_request_id = p_request_id and slot_id = p_slot_id));
end;
$$;

-- Staff marks a slot unavailable (also used to simulate availability changing mid-turn).
create function public.withdraw_slot(p_tenant_id uuid, p_code text) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
begin
  if coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') <> 'service_role'
     and not app.can_write(p_tenant_id) then
    raise exception 'not allowed for this business' using errcode = '42501';
  end if;
  update public.slots set status = 'withdrawn'
  where tenant_id = p_tenant_id and code = p_code and status = 'open';
  return jsonb_build_object('withdrawn', found);
end;
$$;

-- ---------------------------------------------------------------------------
-- RLS and privileges
-- ---------------------------------------------------------------------------

alter table public.slots enable row level security;
alter table public.booking_requests enable row level security;
alter table public.booking_rejections enable row level security;
alter table public.booking_offers enable row level security;
alter table public.outbound_messages enable row level security;
alter table public.appointments enable row level security;
alter table public.booking_turns enable row level security;
alter table public.ai_decisions enable row level security;

create policy slots_select_member on public.slots
  for select to authenticated using (tenant_id in (select app.member_tenant_ids()));
create policy booking_requests_select_member on public.booking_requests
  for select to authenticated using (tenant_id in (select app.member_tenant_ids()));
create policy booking_rejections_select_member on public.booking_rejections
  for select to authenticated using (tenant_id in (select app.member_tenant_ids()));
create policy booking_offers_select_member on public.booking_offers
  for select to authenticated using (tenant_id in (select app.member_tenant_ids()));
create policy outbound_messages_select_member on public.outbound_messages
  for select to authenticated using (tenant_id in (select app.member_tenant_ids()));
create policy appointments_select_member on public.appointments
  for select to authenticated using (tenant_id in (select app.member_tenant_ids()));
create policy booking_turns_select_member on public.booking_turns
  for select to authenticated using (tenant_id in (select app.member_tenant_ids()));
create policy ai_decisions_select_member on public.ai_decisions
  for select to authenticated using (tenant_id in (select app.member_tenant_ids()));

revoke all on public.slots, public.booking_requests, public.booking_rejections, public.booking_offers,
  public.outbound_messages, public.appointments, public.booking_turns, public.ai_decisions
  from anon, authenticated;
grant select on public.slots, public.booking_requests, public.booking_rejections, public.booking_offers,
  public.outbound_messages, public.appointments, public.booking_turns, public.ai_decisions
  to authenticated;

revoke execute on all functions in schema app from public, anon, authenticated;
grant execute on function app.member_tenant_ids(), app.writer_tenant_ids(), app.is_member(uuid),
  app.can_write(uuid), app.current_sandbox(), app.owned_sandbox(), app.is_valid_timezone(text)
  to authenticated, service_role;

revoke execute on function public.booking_prepare_turn(uuid), public.booking_refresh_turn(uuid),
  public.booking_apply_decision(uuid, integer, integer, text, text, jsonb, jsonb),
  public.claim_outbound(uuid), public.mark_outbound_submitted(uuid, text),
  public.record_rejection(uuid, uuid) from public, anon, authenticated;
grant execute on function public.booking_prepare_turn(uuid), public.booking_refresh_turn(uuid),
  public.booking_apply_decision(uuid, integer, integer, text, text, jsonb, jsonb),
  public.claim_outbound(uuid), public.mark_outbound_submitted(uuid, text),
  public.record_rejection(uuid, uuid) to service_role;
revoke execute on function public.withdraw_slot(uuid, text) from public, anon;
grant execute on function public.withdraw_slot(uuid, text) to authenticated, service_role;
