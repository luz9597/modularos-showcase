-- Unsigned or malformed webhook floods must not turn into unbounded writes: record at most
-- 60 refusals a minute, then drop the record (the HTTP refusal itself still happens).
create or replace function public.record_provider_rejection(p_decision text, p_detail jsonb) returns void
language plpgsql security definer
set search_path = ''
as $$
begin
  begin
    perform app.hit_rate_limit('provider-rejections', 60, interval '1 minute');
  exception when sqlstate 'MO010' then
    return;
  end;
  insert into public.routing_events (sandbox_id, source, decision, detail)
  select s.id, 'provider', p_decision, coalesce(p_detail, '{}')
  from public.sandboxes s where s.kind = 'reference'
    and p_decision in ('rejected_signature', 'rejected_invalid_payload');
end;
$$;

revoke execute on function public.record_provider_rejection(text, jsonb) from public, anon, authenticated;
grant execute on function public.record_provider_rejection(text, jsonb) to service_role;
