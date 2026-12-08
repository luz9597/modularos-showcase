-- Client gallery: token access, package limits, confirmation, expiry, reminders.
begin;
select plan(22);

create function pg_temp.as_user(p_sub uuid) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_sub, 'role', 'authenticated')::text, true);
$$;
create function pg_temp.as_anon() returns void language sql as $$
  select set_config('request.jwt.claims', '{"role":"anon"}', true);
$$;

create temp table c (k text primary key, v text);
grant select on c to anon, authenticated, service_role;

do $$
declare v_user uuid := '99999999-0000-4000-8000-000000000008'; v_other uuid := '99999999-0000-4000-8000-000000000009';
begin
  insert into auth.users (id, aud, role, is_anonymous) values (v_user, 'authenticated', 'authenticated', true),
    (v_other, 'authenticated', 'authenticated', true);
  perform pg_temp.as_user(v_other); perform public.provision_sandbox();
  perform pg_temp.as_user(v_user); perform public.provision_sandbox();
  insert into c values ('user', v_user), ('other', v_other);
  insert into c select 'forma', t.id from public.tenants t join public.sandboxes s on s.id = t.sandbox_id
    where s.owner_user_id = v_user and t.slug = 'forma';
  insert into c select 'fresh', g.id from public.galleries g where g.tenant_id = (select v::uuid from c where k = 'forma') and g.title like 'Portrait%';
  insert into c select 'expiring', g.id from public.galleries g where g.tenant_id = (select v::uuid from c where k = 'forma') and g.title like 'Family%';
  insert into c select 'expired', g.id from public.galleries g where g.tenant_id = (select v::uuid from c where k = 'forma') and g.title like 'Headshots%';
  insert into c select 'token', public.issue_gallery_link((select v::uuid from c where k = 'fresh')) ->> 'token';
  insert into c select 'token_expiring', public.issue_gallery_link((select v::uuid from c where k = 'expiring')) ->> 'token';
  insert into c select 'token_expired', public.issue_gallery_link((select v::uuid from c where k = 'expired')) ->> 'token';
  insert into c select 'foreign_photo', p.id from public.gallery_photos p where p.gallery_id = (select v::uuid from c where k = 'expiring') limit 1;
end $$;

insert into c select 'p' || position, id from public.gallery_photos
  where gallery_id = (select v::uuid from c where k = 'fresh') and position <= 11;
create function pg_temp.photo(n int) returns uuid language sql as $$
  select v::uuid from c where k = 'p' || n;
$$;

select is(length((select v from c where k = 'token')), 43, 'a link token carries 256 bits (43 base64url characters)');

select pg_temp.as_user((select v::uuid from c where k = 'user'));
set local role authenticated;
select throws_ok($$ select token_hash from public.galleries limit 1 $$, '42501', null,
  'staff can list galleries but cannot read token hashes');
reset role;

select pg_temp.as_anon();
set local role anon;
create temp table view_fresh as select public.gallery_view((select v from c where k = 'token')) as r;
select is(jsonb_array_length((select r -> 'photos' from view_fresh)), 24, 'the link opens the gallery without an account');
select is((select (r -> 'gallery' ->> 'photo_limit')::int from view_fresh), 10, 'with the package limit from the package capability');
select throws_ok($$ select public.gallery_view('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA') $$, 'MO009', 'gallery not available',
  'an unknown token is refused');
select throws_ok($$ select public.gallery_view((select v from c where k = 'token_expired')) $$, 'MO009', 'gallery not available',
  'an expired gallery is refused with the same message, so tokens cannot be probed');
select throws_ok($$ select * from public.galleries $$, '42501', null, 'anonymous visitors have no table access at all');

select throws_ok($$ select public.gallery_select((select v from c where k = 'token'), (select v::uuid from c where k = 'foreign_photo'), true) $$,
  '23503', null, 'a photo from another gallery cannot be selected through this link');
select lives_ok($$ select public.gallery_select((select v from c where k = 'token'), pg_temp.photo(n), true) from generate_series(1, 10) n $$,
  'selecting up to the limit works');
select throws_ok($$ select public.gallery_select((select v from c where k = 'token'), pg_temp.photo(11), true) $$, 'MO008', null,
  'the 11th photo is refused by the database, whatever the client shows');
select is((public.gallery_select((select v from c where k = 'token'), pg_temp.photo(1), false) ->> 'selected_count')::int, 9,
  'removing one frees a place');
select is((public.gallery_select((select v from c where k = 'token'), pg_temp.photo(11), true) ->> 'selected_count')::int, 10,
  'and another can take it');

select is(public.gallery_confirm((select v from c where k = 'token')) ->> 'status', 'confirmed', 'the client confirms the selection');
select throws_ok($$ select public.gallery_select((select v from c where k = 'token'), pg_temp.photo(2), false) $$, 'MO009', null,
  'a confirmed selection cannot change');
select throws_ok($$ select public.gallery_select((select v from c where k = 'token'), pg_temp.photo(1), false) $$, 'MO009', null,
  'not even through a change that would touch no row');
select is(public.gallery_confirm((select v from c where k = 'token')) ->> 'status', 'confirmed', 'confirming again is harmless');
select throws_ok($$ select public.gallery_confirm((select v from c where k = 'token_expiring')) $$, '22023', null,
  'confirming nothing is refused');
reset role;

-- Reminders: the expiring gallery is eligible once; a downloaded gallery is not.
select is(app.run_gallery_reminders((select v::uuid from c where k = 'forma')), 1, 'the gallery expiring within 48 hours gets a reminder');
select is(app.run_gallery_reminders((select v::uuid from c where k = 'forma')), 0, 'running the job again sends nothing new');

select set_config('request.jwt.claims', '{"role":"service_role"}', true);
set local role service_role;
select public.gallery_record_download((select v from c where k = 'token'), pg_temp.photo(2), 'single', 'url_issued');
select throws_ok($$ delete from public.gallery_download_events $$, 'MO001', null, 'download history is append-only');
select throws_ok($$ truncate public.gallery_download_events $$, 'MO001', null, 'and cannot be truncated');
reset role;

select pg_temp.as_user((select v::uuid from c where k = 'other'));
set local role authenticated;
select throws_ok($$ select public.issue_gallery_link((select v::uuid from c where k = 'fresh')) $$, '42501', null,
  'a visitor of another sandbox cannot issue a link to this gallery');
reset role;

select * from finish();
rollback;
