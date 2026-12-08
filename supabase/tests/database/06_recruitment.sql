-- Historical integrity: publishing a new question version never changes an existing interview.
begin;
select plan(16);

create function pg_temp.as_user(p_sub uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_sub, 'role', 'authenticated')::text, true);
$$;

create temp table c (k text primary key, v uuid);
grant select on c to authenticated, service_role;

do $$
declare v_user uuid := 'ffffffff-0000-4000-8000-000000000006'; v_other uuid := 'ffffffff-0000-4000-8000-000000000007';
begin
  insert into auth.users (id, aud, role, is_anonymous) values (v_user, 'authenticated', 'authenticated', true),
    (v_other, 'authenticated', 'authenticated', true);
  perform pg_temp.as_user(v_other);
  perform public.provision_sandbox();
  perform pg_temp.as_user(v_user);
  perform public.provision_sandbox();
  insert into c values ('user', v_user), ('other', v_other);
  insert into c select 'meridian', t.id from public.tenants t join public.sandboxes s on s.id = t.sandbox_id
    where s.owner_user_id = v_user and t.slug = 'meridian';
  insert into c select 'forma', t.id from public.tenants t join public.sandboxes s on s.id = t.sandbox_id
    where s.owner_user_id = v_user and t.slug = 'forma';
  insert into c select 'question', q.id from public.questions q where q.tenant_id = (select v from c where k = 'meridian') and q.key = 'data-safety';
  insert into c select 'old_interview', i.id from public.interviews i where i.tenant_id = (select v from c where k = 'meridian');
  insert into c select 'template', t.id from public.interview_templates t where t.tenant_id = (select v from c where k = 'meridian');
  insert into c select 'candidate', x.id from public.candidates x where x.tenant_id = (select v from c where k = 'meridian') and x.name = 'Ana Lindqvist';
end $$;

-- What the historical interview looked like before anything is published.
create temp table before_snapshot as
  select iq.position, iq.question_version_id, qv.version, qv.prompt, a.answer
  from public.interview_questions iq
  join public.question_versions qv on qv.id = iq.question_version_id
  left join public.interview_answers a on a.interview_question_id = iq.id
  where iq.interview_id = (select v from c where k = 'old_interview');

select is((select bs.version from before_snapshot bs join public.question_versions qv on qv.id = bs.question_version_id
           where qv.question_id = (select v from c where k = 'question')), 1,
  'seed: the completed interview asked version 1 of the data-safety question');
select is((select max(version) from public.question_versions where question_id = (select v from c where k = 'question')), 2,
  'seed: the library has since moved to version 2');

select pg_temp.as_user((select v from c where k = 'user'));
select is(public.publish_question_version((select v from c where k = 'question'),
  'Version three of the data safety question, published during the test.') ->> 'version', '3',
  'a member publishes version 3');

select set_eq(
  $$ select iq.position, iq.question_version_id, qv.version, qv.prompt, a.answer
     from public.interview_questions iq
     join public.question_versions qv on qv.id = iq.question_version_id
     left join public.interview_answers a on a.interview_question_id = iq.id
     where iq.interview_id = (select v from c where k = 'old_interview') $$,
  $$ select * from before_snapshot $$,
  'the historical interview is identical after publishing: same versions, same text, same answers');

create temp table new_iv as select public.start_interview((select v from c where k = 'meridian'),
  (select v from c where k = 'candidate'), (select v from c where k = 'template'),
  array['You moved from design to engineering. What carried over?']) as r;
select is(
  (select qv.version from public.interview_questions iq join public.question_versions qv on qv.id = iq.question_version_id
   where iq.interview_id = (select (r ->> 'interview_id')::uuid from new_iv) and qv.question_id = (select v from c where k = 'question')),
  3, 'a new interview binds the latest version');
select is((select (r ->> 'questions')::int from new_iv), 5, 'template questions plus one candidate-specific question');
select is(
  (select q.scope from public.interview_questions iq join public.question_versions qv on qv.id = iq.question_version_id
   join public.questions q on q.id = qv.question_id
   where iq.interview_id = (select (r ->> 'interview_id')::uuid from new_iv) and iq.position = 5),
  'candidate', 'the extra question is scoped to that candidate');

select throws_ok($$ select public.record_answer(
    (select id from public.interview_questions where interview_id = (select v from c where k = 'old_interview') limit 1), 'rewrite') $$,
  'MO007', null, 'answers of a completed interview cannot be changed');
select throws_ok($$ select public.complete_interview((select v from c where k = 'old_interview')) $$,
  'MO007', null, 'a completed interview cannot be completed or reopened again');

-- Below the API, as the service role.
select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select throws_ok($$ update public.question_versions set prompt = 'edited' where question_id = (select v from c where k = 'question') $$,
  'MO006', null, 'question versions cannot be edited, even by the service role');
select throws_ok($$ delete from public.question_versions where question_id = (select v from c where k = 'question') $$,
  'MO006', null, 'question versions cannot be deleted');
select throws_ok($$ update public.interview_questions set question_version_id = question_version_id
                    where interview_id = (select v from c where k = 'old_interview') $$,
  'MO006', null, 'an interview''s bound questions cannot be re-pointed');
select throws_ok($$ insert into public.interview_questions (tenant_id, interview_id, question_version_id, position)
                    select tenant_id, (select v from c where k = 'old_interview'), id, 99 from public.question_versions
                    where question_id = (select v from c where k = 'question') and version = 3 $$,
  'MO007', null, 'questions cannot be added to an existing interview');
reset role;

-- An in-progress interview started in an earlier transaction cannot gain questions either.
alter table public.interviews disable trigger interviews_transition;
update public.interviews set created_xact = '1'::xid8 where id = (select (r ->> 'interview_id')::uuid from new_iv);
alter table public.interviews enable trigger interviews_transition;
select throws_ok($$ insert into public.interview_questions (tenant_id, interview_id, question_version_id, position)
                    select tenant_id, (select (r ->> 'interview_id')::uuid from new_iv), id, 99 from public.question_versions
                    where question_id = (select v from c where k = 'question') and version = 3 $$,
  'MO007', null, 'binding happens only in the transaction that starts the interview');

-- Tenant boundaries.
select pg_temp.as_user((select v from c where k = 'user'));
select throws_ok($$ select public.start_interview((select v from c where k = 'forma'), (select v from c where k = 'candidate'),
                    (select v from c where k = 'template')) $$,
  '23503', null, 'an interview cannot use another business''s candidate and template');
select pg_temp.as_user((select v from c where k = 'other'));
select throws_ok($$ select public.publish_question_version((select v from c where k = 'question'), 'Hijacked version text here') $$,
  '42501', null, 'a visitor of another sandbox cannot publish a version of this question');

select * from finish();
rollback;
