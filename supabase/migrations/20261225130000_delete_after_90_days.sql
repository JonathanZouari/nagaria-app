-- docs/DATA-MODEL.md 8: transcripts go 90 days after the request closed, drafts after 90 quiet days.
create function public.delete_expired()
returns void
language sql
security invoker
set search_path = ''
as $$
  delete from public.conversations c using public.requests r
    where r.id = c.request_id and r.closed_at < now() - interval '90 days';
  delete from public.requests
    where status = 'draft' and last_activity_at < now() - interval '90 days';
$$;
grant delete on public.requests, public.conversations to service_role;
revoke execute on function public.delete_expired from public, anon, authenticated;
grant execute on function public.delete_expired to service_role;
