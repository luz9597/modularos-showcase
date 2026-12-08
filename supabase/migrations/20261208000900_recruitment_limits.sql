-- Recruitment limits and seed timestamps.
--
-- 1. A visitor could grow their sandbox without bound through the recruitment
--    functions. Writes are now rate limited per business, and row counts per business
--    are capped (MO010, the same code as the messaging quota).
-- 2. The seeded completed interview showed completed_at before started_at, and
--    versions 1 and 2 of the moved question shared one created_at. The seed now
--    writes a consistent history: v1 a week ago, the interview two days ago, v2 since.

-- ---------------------------------------------------------------------------
-- 1a. Rate limit on every recruitment write path (all go through assert_writer).
-- ---------------------------------------------------------------------------
create or replace function app.assert_writer(p_tenant_id uuid) returns void
language plpgsql volatile security definer
set search_path = ''
as $$
begin
  if coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') = 'service_role' then
    return;
  end if;
  if not app.can_write(p_tenant_id) then
    raise exception 'not allowed for this business' using errcode = '42501';
  end if;
  perform app.hit_rate_limit('recruitment:' || p_tenant_id, 60, interval '1 minute');
end;
$$;

-- ---------------------------------------------------------------------------
-- 1b. Row caps per business. A soft cap: two concurrent inserts can pass it by one
--     each, which is fine for its purpose (bounding a demo sandbox), not an invariant.
-- ---------------------------------------------------------------------------
create function app.enforce_tenant_row_cap() returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  v_max integer := TG_ARGV[0]::integer;
  v_count integer;
begin
  execute format('select count(*) from %I.%I where tenant_id = $1', TG_TABLE_SCHEMA, TG_TABLE_NAME)
    into v_count using new.tenant_id;
  if v_count >= v_max then
    raise exception 'demo sandbox limit reached for %', TG_TABLE_NAME using errcode = 'MO010';
  end if;
  return new;
end;
$$;

revoke execute on function app.enforce_tenant_row_cap() from public, anon, authenticated;

create trigger questions_row_cap before insert on public.questions
  for each row execute function app.enforce_tenant_row_cap('60');
create trigger question_versions_row_cap before insert on public.question_versions
  for each row execute function app.enforce_tenant_row_cap('400');
create trigger interviews_row_cap before insert on public.interviews
  for each row execute function app.enforce_tenant_row_cap('100');

-- ---------------------------------------------------------------------------
-- 2. Seed with a consistent timeline. The interview is inserted directly so its
--    started_at can be in the past; binding still happens in this transaction,
--    as app.bind_only_at_start requires.
-- ---------------------------------------------------------------------------
create or replace function app.seed_recruitment(p_tenant_id uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_template uuid;
  v_q uuid;
  v_pos integer := 0;
  v_q_spec record;
  v_cand_a uuid;
  v_cand_b uuid;
  v_interview uuid;
  v_moving uuid;
  v_library_at timestamptz := now() - interval '7 days';
  v_started_at timestamptz := now() - interval '2 days 1 hour';
  v_completed_at timestamptz := now() - interval '2 days';
  v_v2_at timestamptz := now() - interval '1 day';
begin
  insert into public.interview_templates (tenant_id, name) values (p_tenant_id, 'Product engineer')
  returning id into v_template;

  for v_q_spec in select * from (values
    ('ownership', 'Tell us about a production problem you owned from first alert to the fix.', 'Listen for what they did, not what the team did.'),
    ('tradeoffs', 'Describe a technical decision where you chose the simpler option on purpose.', null),
    ('data-safety', 'How would you make sure one customer can never see another customer''s data?', 'Strong answers name the enforcement layer.'),
    ('learning', 'What did you learn in the last month that changed how you work?', null)
  ) as t(key, prompt, guidance)
  loop
    v_pos := v_pos + 1;
    insert into public.questions (tenant_id, key, created_at) values (p_tenant_id, v_q_spec.key, v_library_at)
    returning id into v_q;
    insert into public.question_versions (tenant_id, question_id, version, prompt, guidance, created_at)
    values (p_tenant_id, v_q, 1, v_q_spec.prompt, v_q_spec.guidance, v_library_at);
    insert into public.template_items (template_id, tenant_id, position, question_id)
    values (v_template, p_tenant_id, v_pos, v_q);
    if v_q_spec.key = 'data-safety' then v_moving := v_q; end if;
  end loop;

  insert into public.candidates (tenant_id, name, role_applied, created_at)
  values (p_tenant_id, 'Sam Okafor', 'Product engineer', v_library_at)
  returning id into v_cand_a;
  insert into public.candidates (tenant_id, name, role_applied)
  values (p_tenant_id, 'Ana Lindqvist', 'Product engineer')
  returning id into v_cand_b;

  -- A completed interview on version 1 ...
  insert into public.interviews (tenant_id, candidate_id, template_id, started_at)
  values (p_tenant_id, v_cand_a, v_template, v_started_at)
  returning id into v_interview;
  insert into public.interview_questions (tenant_id, interview_id, question_version_id, position)
  select p_tenant_id, v_interview, qv.id, ti.position
  from public.template_items ti
  join public.question_versions qv on qv.question_id = ti.question_id and qv.version = 1
  where ti.template_id = v_template;
  insert into public.interview_answers (interview_question_id, tenant_id, answer, recorded_at)
  select q.id, p_tenant_id, 'Synthetic answer ' || q.position, v_started_at + q.position * interval '10 minutes'
  from public.interview_questions q where q.interview_id = v_interview;
  update public.interviews set status = 'completed', completed_at = v_completed_at where id = v_interview;
  perform app.audit((select sandbox_id from public.tenants where id = p_tenant_id), p_tenant_id,
                    'seed', 'interview.started', 'interview', v_interview, jsonb_build_object('questions', v_pos));

  -- ... then the question moves to version 2.
  insert into public.question_versions (tenant_id, question_id, version, prompt, guidance, created_at)
  values (p_tenant_id, v_moving, 2,
          'Walk us through how you would stop one business from ever reading another business''s records, and how you would prove it.',
          'Strong answers name the enforcement layer and a test that would fail if it broke.',
          v_v2_at);
end;
$$;
