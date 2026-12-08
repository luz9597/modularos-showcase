-- Recruitment: versioned interview questions.
--
-- Invariant: updating a common question never alters the questions of an existing
-- interview. Questions carry no text; text lives in immutable version rows, and an
-- interview binds version ids at start. Neither versions nor bindings can change.

create table public.candidates (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  name text not null check (length(name) between 2 and 80),
  role_applied text not null check (length(role_applied) between 2 and 80),
  created_at timestamptz not null default now(),
  unique (tenant_id, id)
);

create table public.questions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  key text not null check (key ~ '^[a-z0-9][a-z0-9_-]{1,60}$'),
  scope text not null default 'library' check (scope in ('library', 'candidate')),
  candidate_id uuid,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, key),
  check ((scope = 'candidate') = (candidate_id is not null)),
  foreign key (tenant_id, candidate_id) references public.candidates (tenant_id, id) on delete cascade
);

create table public.question_versions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  question_id uuid not null,
  version integer not null check (version >= 1),
  prompt text not null check (length(prompt) between 5 and 1000),
  guidance text,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (question_id, version),
  foreign key (tenant_id, question_id) references public.questions (tenant_id, id) on delete cascade
);

create function app.reject_version_mutation() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and current_user = (
       select pg_catalog.pg_get_userbyid(c.relowner) from pg_catalog.pg_class c where c.oid = tg_relid) then
    return old;
  end if;
  raise exception '% rows are immutable; publish a new version instead', tg_table_name
    using errcode = 'MO006';
end;
$$;

create trigger question_versions_immutable
  before update or delete on public.question_versions
  for each row execute function app.reject_version_mutation();
create trigger question_versions_no_truncate
  before truncate on public.question_versions
  for each statement execute function app.reject_version_mutation();

create table public.interview_templates (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null references public.tenants (id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now(),
  unique (tenant_id, id),
  unique (tenant_id, name)
);

create table public.template_items (
  template_id uuid not null,
  tenant_id uuid not null,
  position smallint not null check (position between 1 and 50),
  question_id uuid not null,
  primary key (template_id, position),
  unique (template_id, question_id),
  foreign key (tenant_id, template_id) references public.interview_templates (tenant_id, id) on delete cascade,
  foreign key (tenant_id, question_id) references public.questions (tenant_id, id) on delete cascade
);

create table public.interviews (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  candidate_id uuid not null,
  template_id uuid not null,
  status text not null default 'in_progress' check (status in ('in_progress', 'completed')),
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  created_xact xid8 not null default pg_catalog.pg_current_xact_id(),
  unique (tenant_id, id),
  check ((status = 'completed') = (completed_at is not null)),
  foreign key (tenant_id, candidate_id) references public.candidates (tenant_id, id) on delete cascade,
  foreign key (tenant_id, template_id) references public.interview_templates (tenant_id, id) on delete cascade
);

-- A completed interview never reopens and never changes.
create function app.interview_transition() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.status = 'completed' then
    raise exception 'completed interviews are locked' using errcode = 'MO007';
  end if;
  if (new.tenant_id, new.candidate_id, new.template_id, new.started_at, new.created_xact)
     is distinct from (old.tenant_id, old.candidate_id, old.template_id, old.started_at, old.created_xact) then
    raise exception 'interview identity is immutable' using errcode = 'MO007';
  end if;
  return new;
end;
$$;

create trigger interviews_transition
  before update on public.interviews
  for each row execute function app.interview_transition();

create table public.interview_questions (
  id uuid primary key default gen_random_uuid(),
  tenant_id uuid not null,
  interview_id uuid not null,
  question_version_id uuid not null,
  position smallint not null,
  unique (tenant_id, id),
  unique (interview_id, position),
  foreign key (tenant_id, interview_id) references public.interviews (tenant_id, id) on delete cascade,
  foreign key (tenant_id, question_version_id) references public.question_versions (tenant_id, id) on delete cascade
);

create trigger interview_questions_immutable
  before update or delete on public.interview_questions
  for each row execute function app.reject_version_mutation();
create trigger interview_questions_no_truncate
  before truncate on public.interview_questions
  for each statement execute function app.reject_version_mutation();

-- Questions can only be bound while the interview is being started (same transaction as
-- the interview row), so nothing can be added to an interview later.
create function app.bind_only_at_start() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if not exists (select 1 from public.interviews i
                 where i.id = new.interview_id and i.status = 'in_progress'
                   and i.created_xact = pg_catalog.pg_current_xact_id()) then
    raise exception 'questions are bound when the interview starts, not later' using errcode = 'MO007';
  end if;
  return new;
end;
$$;

create trigger interview_questions_bind_at_start
  before insert on public.interview_questions
  for each row execute function app.bind_only_at_start();

create table public.interview_answers (
  interview_question_id uuid primary key,
  tenant_id uuid not null,
  answer text not null check (length(answer) <= 4000),
  recorded_at timestamptz not null default now(),
  foreign key (tenant_id, interview_question_id) references public.interview_questions (tenant_id, id) on delete cascade
);

create function app.answer_while_in_progress() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and current_user = (
       select pg_catalog.pg_get_userbyid(c.relowner) from pg_catalog.pg_class c where c.oid = tg_relid) then
    return old;
  end if;
  if exists (select 1 from public.interview_questions q join public.interviews i on i.id = q.interview_id
             where q.id = coalesce(new.interview_question_id, old.interview_question_id) and i.status = 'completed') then
    raise exception 'answers of a completed interview are locked' using errcode = 'MO007';
  end if;
  return coalesce(new, old);
end;
$$;

create trigger interview_answers_locked_after_completion
  before insert or update or delete on public.interview_answers
  for each row execute function app.answer_while_in_progress();

-- ---------------------------------------------------------------------------
-- API (members who can write). Every function checks the tenant itself.
-- ---------------------------------------------------------------------------

create function app.assert_writer(p_tenant_id uuid) returns void
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'role', '') <> 'service_role'
     and not app.can_write(p_tenant_id) then
    raise exception 'not allowed for this business' using errcode = '42501';
  end if;
end;
$$;

create function public.create_question(p_tenant_id uuid, p_key text, p_prompt text, p_guidance text default null)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_q uuid;
  v_v uuid;
begin
  perform app.assert_writer(p_tenant_id);
  insert into public.questions (tenant_id, key) values (p_tenant_id, p_key) returning id into v_q;
  insert into public.question_versions (tenant_id, question_id, version, prompt, guidance)
  values (p_tenant_id, v_q, 1, p_prompt, p_guidance) returning id into v_v;
  perform app.audit((select sandbox_id from public.tenants where id = p_tenant_id), p_tenant_id,
                    coalesce(auth.uid()::text, 'service'), 'question.created', 'question', v_q, jsonb_build_object('key', p_key));
  return jsonb_build_object('question_id', v_q, 'version_id', v_v, 'version', 1);
end;
$$;

create function public.publish_question_version(p_question_id uuid, p_prompt text, p_guidance text default null)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_q public.questions;
  v_next integer;
  v_v uuid;
begin
  select * into v_q from public.questions where id = p_question_id for update;
  if not found then
    raise exception 'unknown question' using errcode = '22023';
  end if;
  perform app.assert_writer(v_q.tenant_id);
  select coalesce(max(version), 0) + 1 into v_next from public.question_versions where question_id = v_q.id;
  insert into public.question_versions (tenant_id, question_id, version, prompt, guidance)
  values (v_q.tenant_id, v_q.id, v_next, p_prompt, p_guidance) returning id into v_v;
  perform app.audit((select sandbox_id from public.tenants where id = v_q.tenant_id), v_q.tenant_id,
                    coalesce(auth.uid()::text, 'service'), 'question.version_published', 'question', v_q.id,
                    jsonb_build_object('version', v_next));
  return jsonb_build_object('question_id', v_q.id, 'version_id', v_v, 'version', v_next);
end;
$$;

create function app.start_interview(
  p_tenant_id uuid, p_candidate_id uuid, p_template_id uuid, p_extra_prompts text[] default '{}'
) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_interview uuid;
  v_pos integer := 0;
  v_item record;
  v_prompt text;
  v_q uuid;
  v_v uuid;
begin
  if coalesce(array_length(p_extra_prompts, 1), 0) > 5 then
    raise exception 'at most 5 candidate-specific questions' using errcode = '22023';
  end if;

  insert into public.interviews (tenant_id, candidate_id, template_id)
  values (p_tenant_id, p_candidate_id, p_template_id) returning id into v_interview;

  -- Bind the latest version of each template question as of now.
  for v_item in
    select ti.position, (select qv.id from public.question_versions qv
                         where qv.question_id = ti.question_id order by qv.version desc limit 1) as version_id
    from public.template_items ti
    where ti.template_id = p_template_id and ti.tenant_id = p_tenant_id
    order by ti.position
  loop
    v_pos := v_pos + 1;
    insert into public.interview_questions (tenant_id, interview_id, question_version_id, position)
    values (p_tenant_id, v_interview, v_item.version_id, v_pos);
  end loop;

  foreach v_prompt in array p_extra_prompts loop
    v_pos := v_pos + 1;
    insert into public.questions (tenant_id, key, scope, candidate_id)
    values (p_tenant_id, 'candidate-' || replace(gen_random_uuid()::text, '-', ''), 'candidate', p_candidate_id)
    returning id into v_q;
    insert into public.question_versions (tenant_id, question_id, version, prompt)
    values (p_tenant_id, v_q, 1, v_prompt) returning id into v_v;
    insert into public.interview_questions (tenant_id, interview_id, question_version_id, position)
    values (p_tenant_id, v_interview, v_v, v_pos);
  end loop;

  if v_pos = 0 then
    raise exception 'an interview needs at least one question' using errcode = '22023';
  end if;
  perform app.audit((select sandbox_id from public.tenants where id = p_tenant_id), p_tenant_id,
                    coalesce(auth.uid()::text, 'service'), 'interview.started', 'interview', v_interview,
                    jsonb_build_object('questions', v_pos));
  return jsonb_build_object('interview_id', v_interview, 'questions', v_pos);
end;
$$;

create function public.start_interview(
  p_tenant_id uuid, p_candidate_id uuid, p_template_id uuid, p_extra_prompts text[] default '{}'
) returns jsonb
language plpgsql security definer
set search_path = ''
as $$
begin
  perform app.assert_writer(p_tenant_id);
  return app.start_interview(p_tenant_id, p_candidate_id, p_template_id, p_extra_prompts);
end;
$$;

create function public.record_answer(p_interview_question_id uuid, p_answer text) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
begin
  select tenant_id into v_tenant from public.interview_questions where id = p_interview_question_id;
  if v_tenant is null then
    raise exception 'unknown interview question' using errcode = '22023';
  end if;
  perform app.assert_writer(v_tenant);
  insert into public.interview_answers as a (interview_question_id, tenant_id, answer)
  values (p_interview_question_id, v_tenant, p_answer)
  on conflict (interview_question_id) do update set answer = excluded.answer, recorded_at = now();
end;
$$;

create function public.complete_interview(p_interview_id uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
begin
  select tenant_id into v_tenant from public.interviews where id = p_interview_id;
  if v_tenant is null then
    raise exception 'unknown interview' using errcode = '22023';
  end if;
  perform app.assert_writer(v_tenant);
  update public.interviews set status = 'completed', completed_at = now() where id = p_interview_id;
  perform app.audit((select sandbox_id from public.tenants where id = v_tenant), v_tenant,
                    coalesce(auth.uid()::text, 'service'), 'interview.completed', 'interview', p_interview_id, '{}');
end;
$$;

-- ---------------------------------------------------------------------------
-- RLS and privileges
-- ---------------------------------------------------------------------------

alter table public.candidates enable row level security;
alter table public.questions enable row level security;
alter table public.question_versions enable row level security;
alter table public.interview_templates enable row level security;
alter table public.template_items enable row level security;
alter table public.interviews enable row level security;
alter table public.interview_questions enable row level security;
alter table public.interview_answers enable row level security;

create policy candidates_select_member on public.candidates
  for select to authenticated using (tenant_id in (select app.member_tenant_ids()));
create policy questions_select_member on public.questions
  for select to authenticated using (tenant_id in (select app.member_tenant_ids()));
create policy question_versions_select_member on public.question_versions
  for select to authenticated using (tenant_id in (select app.member_tenant_ids()));
create policy interview_templates_select_member on public.interview_templates
  for select to authenticated using (tenant_id in (select app.member_tenant_ids()));
create policy template_items_select_member on public.template_items
  for select to authenticated using (tenant_id in (select app.member_tenant_ids()));
create policy interviews_select_member on public.interviews
  for select to authenticated using (tenant_id in (select app.member_tenant_ids()));
create policy interview_questions_select_member on public.interview_questions
  for select to authenticated using (tenant_id in (select app.member_tenant_ids()));
create policy interview_answers_select_member on public.interview_answers
  for select to authenticated using (tenant_id in (select app.member_tenant_ids()));

revoke all on public.candidates, public.questions, public.question_versions, public.interview_templates,
  public.template_items, public.interviews, public.interview_questions, public.interview_answers
  from anon, authenticated;
grant select on public.candidates, public.questions, public.question_versions, public.interview_templates,
  public.template_items, public.interviews, public.interview_questions, public.interview_answers
  to authenticated;

revoke execute on function app.assert_writer(uuid), app.start_interview(uuid, uuid, uuid, text[])
  from public, anon, authenticated;
-- Trigger functions too: PUBLIC gets execute on new functions by default.
revoke execute on function app.reject_version_mutation(), app.interview_transition(), app.bind_only_at_start(),
  app.answer_while_in_progress() from public, anon, authenticated;
revoke execute on function public.create_question(uuid, text, text, text),
  public.publish_question_version(uuid, text, text),
  public.start_interview(uuid, uuid, uuid, text[]),
  public.record_answer(uuid, text), public.complete_interview(uuid) from public, anon;
grant execute on function public.create_question(uuid, text, text, text),
  public.publish_question_version(uuid, text, text),
  public.start_interview(uuid, uuid, uuid, text[]),
  public.record_answer(uuid, text), public.complete_interview(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- Seed: businesses with the recruitment capability get a library, a template,
-- candidates, and one completed interview on a question that has since moved to v2.
-- ---------------------------------------------------------------------------

create function app.seed_recruitment(p_tenant_id uuid) returns void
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
    insert into public.questions (tenant_id, key) values (p_tenant_id, v_q_spec.key) returning id into v_q;
    insert into public.question_versions (tenant_id, question_id, version, prompt, guidance)
    values (p_tenant_id, v_q, 1, v_q_spec.prompt, v_q_spec.guidance);
    insert into public.template_items (template_id, tenant_id, position, question_id)
    values (v_template, p_tenant_id, v_pos, v_q);
    if v_q_spec.key = 'data-safety' then v_moving := v_q; end if;
  end loop;

  insert into public.candidates (tenant_id, name, role_applied) values (p_tenant_id, 'Sam Okafor', 'Product engineer')
  returning id into v_cand_a;
  insert into public.candidates (tenant_id, name, role_applied) values (p_tenant_id, 'Ana Lindqvist', 'Product engineer')
  returning id into v_cand_b;

  -- A completed interview on version 1 ...
  v_interview := (app.start_interview(p_tenant_id, v_cand_a, v_template) ->> 'interview_id')::uuid;
  insert into public.interview_answers (interview_question_id, tenant_id, answer)
  select q.id, p_tenant_id, 'Synthetic answer ' || q.position
  from public.interview_questions q where q.interview_id = v_interview;
  update public.interviews set status = 'completed', completed_at = now() - interval '2 days',
    started_at = started_at where id = v_interview;

  -- ... then the question moves to version 2.
  insert into public.question_versions (tenant_id, question_id, version, prompt, guidance)
  values (p_tenant_id, v_moving, 2,
          'Walk us through how you would stop one business from ever reading another business''s records, and how you would prove it.',
          'Strong answers name the enforcement layer and a test that would fail if it broke.');
end;
$$;

alter function app.seed_sandbox(uuid, uuid) rename to seed_sandbox_base;

create function app.seed_sandbox(p_sandbox_id uuid, p_visitor_id uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_tenant uuid;
begin
  perform app.seed_sandbox_base(p_sandbox_id, p_visitor_id);
  for v_tenant in
    select t.id from public.tenants t
    join public.tenant_capabilities tc on tc.tenant_id = t.id and tc.capability_key = 'recruitment' and tc.enabled
    where t.sandbox_id = p_sandbox_id
  loop
    perform app.seed_recruitment(v_tenant);
  end loop;
end;
$$;

revoke execute on function app.seed_recruitment(uuid), app.seed_sandbox(uuid, uuid), app.seed_sandbox_base(uuid, uuid)
  from public, anon, authenticated;

-- Backfill sandboxes that already exist.
select app.seed_recruitment(t.id)
from public.tenants t
join public.tenant_capabilities tc on tc.tenant_id = t.id and tc.capability_key = 'recruitment' and tc.enabled
where not exists (select 1 from public.questions q where q.tenant_id = t.id);
