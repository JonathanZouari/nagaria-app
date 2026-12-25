-- One optional photo of the wall, in private storage. Only the backend reads it.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('wall', 'wall', false, 10485760, array['image/jpeg'])
on conflict (id) do nothing;

create table public.files (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  -- Empty means that the photo has no owner any more, and the backend deletes it from the storage.
  request_id uuid references public.requests on delete set null,
  kind text not null check (kind = 'wall'),
  storage_key text not null unique
);
create index files_request on public.files (request_id);
alter table public.files enable row level security;
revoke all on public.files from anon, authenticated;
grant select, insert, update, delete on public.files to service_role;

-- One address cannot fill the database with drafts. The hash changes every day, so nobody can be followed.
alter table public.requests add column caller text;
create index requests_caller on public.requests (caller, created_at);

create or replace function public.delete_personal_data(p_request uuid)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  update public.files set request_id = null where request_id = p_request; -- the backend deletes the photo itself
  delete from public.requests where id = p_request and status = 'draft';
  if found then return; end if;
  update public.requests set contact_name = null, phone = null, city = null, floor = null, has_elevator = null,
    customer_notes = null, change_note = null, lost_note = null, needs_call_reason = null,
    caller = null, link_version = link_version + 1
  where id = p_request and closed_at is not null;
  if not found then
    raise exception 'still_open' using errcode = 'P0001';
  end if;
  delete from public.conversations where request_id = p_request;
  update public.measurements set note = null where request_id = p_request;
  insert into public.request_events (request_id, type, actor) values (p_request, 'personal_data_deleted', 'carpenter');
end;
$$;
