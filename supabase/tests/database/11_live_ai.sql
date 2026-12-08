-- Live model budget: 20 calls a day per sandbox, only the Edge Function may ask.
begin;
select plan(4);

create temp table c (k text primary key, v uuid);
do $$
declare v_user uuid := 'ffffffff-0000-4000-8000-00000000000d';
begin
  insert into auth.users (id, aud, role, is_anonymous) values (v_user, 'authenticated', 'authenticated', true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_user, 'role', 'authenticated')::text, true);
  perform public.provision_sandbox();
  insert into c select 'message', m.id from public.messages m
    join public.tenants t on t.id = m.tenant_id join public.sandboxes s on s.id = t.sandbox_id
    where s.owner_user_id = v_user limit 1;
end $$;

select is(has_function_privilege('authenticated', 'public.claim_live_ai_call(uuid)', 'execute'), false,
  'a signed-in visitor cannot claim live model calls');
select is(has_function_privilege('anon', 'public.claim_live_ai_call(uuid)', 'execute'), false,
  'nor can an anonymous caller');

select is((select count(*)::int from generate_series(1, 20) i
           where public.claim_live_ai_call((select v from c where k = 'message'))), 20,
  'twenty live calls a day are allowed per sandbox');
select is(public.claim_live_ai_call((select v from c where k = 'message')), false,
  'the twenty-first is refused, so the turn falls back to the simulated model');

select * from finish();
rollback;
