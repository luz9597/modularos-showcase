-- Sandbox growth limits on recruitment, and the seeded timeline.
begin;
select plan(7);

create function pg_temp.as_user(p_sub uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_sub, 'role', 'authenticated')::text, true);
$$;

create temp table c (k text primary key, v uuid);

do $$
declare v_user uuid := 'ffffffff-0000-4000-8000-000000000008';
begin
  insert into auth.users (id, aud, role, is_anonymous) values (v_user, 'authenticated', 'authenticated', true);
  perform pg_temp.as_user(v_user);
  perform public.provision_sandbox();
  insert into c values ('user', v_user);
  insert into c select 'meridian', t.id from public.tenants t join public.sandboxes s on s.id = t.sandbox_id
    where s.owner_user_id = v_user and t.slug = 'meridian';
  insert into c select 'question', q.id from public.questions q
    where q.tenant_id = (select v from c where k = 'meridian') and q.key = 'learning';
  insert into c select 'old_interview', i.id from public.interviews i
    where i.tenant_id = (select v from c where k = 'meridian');
end $$;

-- Seeded history reads in order: library, interview start, completion, version 2.
select ok((select i.started_at < i.completed_at from public.interviews i where i.id = (select v from c where k = 'old_interview')),
  'the seeded completed interview started before it was completed');
select ok((select max(qv.created_at) filter (where qv.version = 1) < min(i.started_at)
             and max(i.completed_at) < max(qv.created_at) filter (where qv.version = 2)
           from public.question_versions qv
           join public.questions q on q.id = qv.question_id and q.key = 'data-safety'
           cross join public.interviews i
           where qv.tenant_id = (select v from c where k = 'meridian') and i.id = (select v from c where k = 'old_interview')),
  'version 1 predates the interview and version 2 follows its completion');
select is((select count(*)::int from public.interview_questions iq
           join public.question_versions qv on qv.id = iq.question_version_id
           where iq.interview_id = (select v from c where k = 'old_interview') and qv.version = 1), 4,
  'the seeded interview is bound to version 1 of all four questions');

-- Rate limit: 60 recruitment writes per business per minute.
select lives_ok($$ do $d$ begin
  perform pg_temp.as_user((select v from c where k = 'user'));
  for i in 1..60 loop
    perform public.publish_question_version((select v from c where k = 'question'), 'Rate limit probe number ' || i);
  end loop; end $d$ $$,
  'sixty writes in a minute are accepted');
select throws_ok($$ select public.publish_question_version((select v from c where k = 'question'), 'One write too many') $$,
  'MO010', null, 'the sixty-first write in the same minute is refused');

-- Row cap: at most 60 questions per business, whoever writes.
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
select lives_ok($$ do $d$ begin
  for i in 1..(60 - (select count(*) from public.questions where tenant_id = (select v from c where k = 'meridian'))) loop
    perform public.create_question((select v from c where k = 'meridian'), 'cap-' || i, 'Cap probe question ' || i);
  end loop; end $d$ $$,
  'questions can be added up to the cap');
select throws_ok($$ select public.create_question((select v from c where k = 'meridian'), 'cap-over', 'One question too many') $$,
  'MO010', null, 'the question after the cap is refused');

select * from finish();
rollback;
