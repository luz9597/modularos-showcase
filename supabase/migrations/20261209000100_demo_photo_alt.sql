-- The demo gallery now uses real CC0 photographs (credits in assets/LICENSES.md), so each
-- seeded photo gets a description as its alt text instead of a number. Same function,
-- same grants; only the alt column changes.


create or replace function app.seed_gallery(p_tenant_id uuid) returns void
language plpgsql security definer
set search_path = ''
as $$
declare
  v_package uuid;
  v_contact uuid;
  v_days integer;
  v_age record;
  v_gallery uuid;
begin
  select coalesce((config ->> 'expiry_days')::int, 7) into v_days
  from public.tenant_capabilities where tenant_id = p_tenant_id and capability_key = 'gallery';

  insert into public.packages (tenant_id, name, photo_limit) values (p_tenant_id, 'Portrait session', 10)
  returning id into v_package;
  select id into v_contact from public.contacts where tenant_id = p_tenant_id order by created_at limit 1;

  for v_age in select * from (values
    ('Portrait session, studio A', interval '1 hour'),
    ('Family session, garden', make_interval(days => v_days) - interval '30 hours'),
    ('Headshots, autumn', make_interval(days => v_days) + interval '1 day')
  ) as t(title, age)
  loop
    insert into public.galleries (tenant_id, contact_id, package_id, title, created_at, expires_at)
    values (p_tenant_id, v_contact, v_package, v_age.title, now() - v_age.age,
            now() - v_age.age + make_interval(days => v_days))
    returning id into v_gallery;
    insert into public.gallery_photos (tenant_id, gallery_id, storage_path, width, height, position, alt)
    select p_tenant_id, v_gallery, 'demo/photo-' || lpad(n::text, 2, '0') || '.webp', 1200, 1500, n,
           (array[
             'A hand holding pale pink petals',
             'Pink and dark red flowers in a glass vase against a mint wall',
             'Yellow and pink flowers against a mint wall',
             'Pink flowers in a small green vase casting a long shadow',
             'Hands arranging wildflowers in a glass jar in window light',
             'Yellow billy button flowers in a white vase',
             'Pale pink apple blossom',
             'Baby''s breath in a glass jar hung on a wooden pew',
             'A rose boutonniere on a navy suit jacket',
             'A pregnant woman in a red dress holding her bump, face out of frame',
             'Silhouette of a pregnant woman by a window',
             'Silhouette of a woman in profile against a sunset sky',
             'Two people walking hand in hand at dusk, in silhouette',
             'Hands crossed over a mustard sweater in an embrace',
             'Two people holding hands, one in a floral dress',
             'A couple holding hands at a wedding, a bouquet beside them',
             'Cupped hands holding fresh spruce tips',
             'Open hands holding a monarch butterfly',
             'Hands with painted nails holding a lit candle jar',
             'A country path lined with autumn trees',
             'Autumn leaves falling in a forest',
             'A red maple leaf on grey pebbles',
             'Red leaves on a branch against yellow autumn foliage',
             'Low sun shining through dark forest trees'
           ])[n]
    from generate_series(1, 24) n;
  end loop;
end;
$$;

