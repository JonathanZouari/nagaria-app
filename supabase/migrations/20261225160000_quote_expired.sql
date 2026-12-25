-- One answer to "is this quote still valid", for the customer's page and for the board.
create function public.expired(q public.quotes) returns boolean
language sql stable security invoker set search_path = '' as $$
  select q.status = 'sent' and q.valid_until < (now() at time zone 'Asia/Jerusalem')::date;
$$;
revoke execute on function public.expired from public, anon, authenticated;
grant execute on function public.expired to service_role;
