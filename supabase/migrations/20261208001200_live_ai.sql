-- Live model budget. A live model call costs money, so each sandbox gets 20 a day and the
-- whole demo 500 a day. The Edge Function asks before every live call; when the answer is
-- false it uses the simulated model and labels the turn as simulated.
create function public.claim_live_ai_call(p_message_id uuid) returns boolean
language plpgsql security definer
set search_path = ''
as $$
declare
  v_sandbox uuid;
begin
  select t.sandbox_id into v_sandbox
  from public.messages m join public.tenants t on t.id = m.tenant_id
  where m.id = p_message_id;
  if v_sandbox is null then
    raise exception 'unknown message' using errcode = '22023';
  end if;
  begin
    perform app.hit_rate_limit('live-ai:' || v_sandbox, 20, interval '1 day');
    perform app.hit_rate_limit('live-ai:global', 500, interval '1 day');
    return true;
  exception when sqlstate 'MO010' then
    -- Both counters roll back with this block, so a refused call is not counted.
    return false;
  end;
end;
$$;

revoke execute on function public.claim_live_ai_call(uuid) from public, anon, authenticated;
grant execute on function public.claim_live_ai_call(uuid) to service_role;
