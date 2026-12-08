-- Structural guarantees: RLS everywhere, least privilege, pinned search_path.
begin;
select plan(7);

select is_empty(
  $$ select table_name from public.rls_coverage() where not rls_enabled or policy_count = 0 $$,
  'every public table has RLS enabled and at least one policy');

select is_empty(
  $$ select table_name, privilege_type from information_schema.role_table_grants
     where grantee = 'anon' and table_schema in ('public', 'private') $$,
  'anon has no table privileges');

select is_empty(
  $$ select table_name, privilege_type from information_schema.role_table_grants
     where grantee = 'authenticated' and table_schema = 'public' and privilege_type <> 'SELECT' $$,
  'authenticated can only SELECT tables; every write goes through a function');

select is_empty(
  $$ select table_name from information_schema.role_table_grants
     where grantee in ('authenticated', 'service_role') and table_schema = 'private' $$,
  'no client role can touch the private schema');

select set_eq(
  $$ select n.nspname || '.' || p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('public', 'app') and has_function_privilege('anon', p.oid, 'execute') $$,
  array['public.gallery_view', 'public.gallery_select', 'public.gallery_confirm'],
  'anon can execute only the three gallery token functions');

select is_empty(
  $$ select n.nspname || '.' || p.proname from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname in ('public', 'app') and p.prosecdef
       and not ('search_path=""' = any (coalesce(p.proconfig, '{}'))) $$,
  'every SECURITY DEFINER function pins an empty search_path');

select set_eq(
  $$ select p.proname::text from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'public' and has_function_privilege('authenticated', p.oid, 'execute')
       and p.proname not like '\_%' $$,
  array['simulate_inbound', 'provision_sandbox', 'reset_sandbox', 'rls_coverage', 'withdraw_slot',
        'create_question', 'publish_question_version', 'start_interview', 'record_answer', 'complete_interview',
        'gallery_view', 'gallery_select', 'gallery_confirm', 'issue_gallery_link', 'run_gallery_reminders',
        'onboard_tenant', 'tenant_config_hashes', 'lab_personas'],
  'authenticated can call exactly the documented public functions');

select * from finish();
rollback;
