-- Voice conversations (docs/DATA-MODEL.md 4.8). Only text is kept, never the recording.

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  request_id uuid not null references public.requests on delete cascade,
  notice_shown_at timestamptz not null default now(), -- the customer agreed before the microphone opened
  call_id text,
  ended_at timestamptz,
  summary text
);
create index conversations_request on public.conversations (request_id);
create index conversations_created on public.conversations (created_at);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  conversation_id uuid not null references public.conversations on delete cascade,
  role text not null check (role in ('customer', 'agent')),
  text text not null check (length(text) between 1 and 4000)
);
create index messages_conversation on public.messages (conversation_id, created_at);

-- Every call costs money, so the limits are checked and the call is counted in one step.
create function public.start_conversation(p_request uuid, p_per_request integer, p_per_day integer)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_id uuid;
begin
  perform pg_advisory_xact_lock(hashtext('start_conversation'));
  -- A call that never reached OpenAI has ended without a call_id and is not counted.
  if (select count(*) from public.conversations
      where request_id = p_request and (call_id is not null or ended_at is null)) >= p_per_request then
    raise exception 'too_many_for_request' using errcode = 'P0001';
  end if;
  if (select count(*) from public.conversations
      where created_at > now() - interval '1 day' and (call_id is not null or ended_at is null)) >= p_per_day then
    raise exception 'too_many_today' using errcode = 'P0001';
  end if;
  insert into public.conversations (request_id) values (p_request) returning id into v_id;
  return v_id;
end;
$$;

alter table public.conversations enable row level security;
alter table public.messages enable row level security;
revoke all on public.conversations, public.messages from anon, authenticated;
revoke execute on function public.start_conversation from public, anon, authenticated;
grant select, insert, update on public.conversations, public.messages to service_role;
grant execute on function public.start_conversation to service_role;
