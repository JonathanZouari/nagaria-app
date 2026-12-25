-- A call counts unless opening it really failed, and one address cannot use up everyone's calls.
alter table public.conversations
  add column failed boolean not null default false,
  add column caller text; -- keyed hash of the address and the date: cannot be followed between days
create index conversations_caller on public.conversations (caller, created_at);
alter table public.messages add column position integer; -- the order it was said, not the order it arrived

drop function public.start_conversation(uuid, integer, integer);
create function public.start_conversation(
  p_request uuid, p_caller text, p_per_request integer, p_per_caller integer, p_per_day integer)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtext('start_conversation'));
  if (select count(*) from public.conversations where request_id = p_request and not failed) >= p_per_request then
    raise exception 'too_many_for_request' using errcode = 'P0001';
  end if;
  if (select count(*) from public.conversations
      where caller = p_caller and not failed and created_at > now() - interval '1 day') >= p_per_caller
    or (select count(*) from public.conversations
      where not failed and created_at > now() - interval '1 day') >= p_per_day then
    raise exception 'too_many_today' using errcode = 'P0001';
  end if;
  insert into public.conversations (request_id, caller) values (p_request, p_caller) returning id into v_id;
  return v_id;
end;
$$;
revoke execute on function public.start_conversation from public, anon, authenticated;
grant execute on function public.start_conversation to service_role;
