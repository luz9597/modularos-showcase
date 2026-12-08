-- Private bucket for demo gallery photos. No storage policies for anon or authenticated:
-- objects are reachable only through signed URLs issued by gallery-access after a token check.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('demo-assets', 'demo-assets', false, 2097152, array['image/webp'])
on conflict (id) do nothing;
