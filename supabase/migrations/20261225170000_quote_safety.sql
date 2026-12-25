-- A price from before the price list was approved is never sent, and two open screens never overwrite each other.
alter table public.quotes add column priced_at timestamptz;
update public.quotes set priced_at = created_at;
alter table public.quotes alter column priced_at set default now(), alter column priced_at set not null;

create function public.outdated(q public.quotes) returns boolean
language sql stable security invoker set search_path = '' as $$
  select coalesce(q.priced_at < (select prices_approved_at from public.settings), false);
$$;

drop function public.save_version(uuid, text, text, jsonb, jsonb, jsonb);
create function public.save_version(
  p_request uuid, p_seen text, p_seen_version integer, p_reason text, p_design jsonb, p_quote jsonb, p_measured jsonb default null)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_status text;
  v_version uuid;
  v_quote uuid;
begin
  select status into v_status from public.requests where id = p_request for update;
  if v_status is distinct from p_seen
    or v_status not in ('waiting_carpenter', 'quote_sent', 'approved', 'measured')
    or (p_measured is not null and v_status <> 'approved')
    or p_seen_version is distinct from (select max(number) from public.design_versions where request_id = p_request) then
    raise exception 'changed_meanwhile' using errcode = 'P0001';
  end if;

  if p_quote is null then
    select version_id into v_version from public.quotes where request_id = p_request and status = 'approved';
  else
    insert into public.design_versions (request_id, number, reason, created_by, design)
    select p_request, coalesce(max(number), 0) + 1, p_reason, 'carpenter', p_design
    from public.design_versions where request_id = p_request
    returning id into v_version;
    update public.quotes set status = 'replaced'
    where request_id = p_request and status in ('draft', 'sent', 'approved');
    insert into public.quotes (request_id, version_id, markup_rate, vat_rate, range_low, range_high,
      subtotal, vat_amount, total, discount_type, discount_value)
    select p_request, v_version, q.markup_rate, q.vat_rate, q.range_low, q.range_high,
      q.subtotal, q.vat_amount, q.total, q.discount_type, q.discount_value
    from jsonb_populate_record(null::public.quotes, p_quote) q
    returning id into v_quote;
    perform public.insert_quote_lines(v_quote, p_quote -> 'lines');
  end if;

  if p_measured is not null then
    insert into public.measurements (request_id, wardrobe_id, width_mm, height_mm, depth_mm, note, applied_version_id)
    values (p_request, 'w1', (p_measured ->> 'width_mm')::integer, (p_measured ->> 'height_mm')::integer,
      (p_measured ->> 'depth_mm')::integer, p_measured ->> 'note', v_version);
  end if;
  update public.requests set last_activity_at = now(),
    status = case when p_quote is null then 'measured' else 'waiting_carpenter' end
  where id = p_request;
  insert into public.request_events (request_id, type, from_status, to_status, actor)
  values (p_request, p_reason, v_status,
    case when p_quote is null then 'measured' else 'waiting_carpenter' end, 'carpenter');
end;
$$;

create or replace function public.send_quote(p_quote uuid, p_total numeric)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_request uuid;
begin
  select request_id into v_request from public.quotes where id = p_quote;
  perform 1 from public.requests where id = v_request and status = 'waiting_carpenter' for update;
  if not found then
    raise exception 'changed_meanwhile' using errcode = 'P0001';
  end if;
  if exists (select 1 from public.quotes q where q.id = p_quote and public.outdated(q)) then
    raise exception 'old_prices' using errcode = 'P0001';
  end if;
  update public.quotes set status = 'sent', sent_at = now(),
    valid_until = (now() at time zone 'Asia/Jerusalem')::date + (select quote_valid_days from public.settings)
  where id = p_quote and status = 'draft' and total = p_total;
  if not found then
    raise exception 'changed_meanwhile' using errcode = 'P0001';
  end if;
  update public.requests set status = 'quote_sent', change_note = null, waiting_customer_since = null,
    last_activity_at = now() where id = v_request;
  insert into public.request_events (request_id, type, from_status, to_status, actor)
  values (v_request, 'quote_sent', 'waiting_carpenter', 'quote_sent', 'carpenter');
end;
$$;

create or replace function public.decide_quote(p_request uuid, p_quote uuid, p_approve boolean, p_note text)
returns text language plpgsql security invoker set search_path = '' as $$
declare
  v_quote public.quotes;
  v_copy uuid;
  v_status text;
begin
  perform 1 from public.requests where id = p_request and status = 'quote_sent' for update;
  if not found then
    raise exception 'changed_meanwhile' using errcode = 'P0001';
  end if;
  select * into v_quote from public.quotes where id = p_quote and request_id = p_request and status = 'sent';
  if not found then
    raise exception 'changed_meanwhile' using errcode = 'P0001';
  end if;
  if p_approve then
    if v_quote.valid_until < (now() at time zone 'Asia/Jerusalem')::date then
      raise exception 'expired' using errcode = 'P0001';
    end if;
    update public.quotes set status = 'approved', approved_at = now() where id = p_quote;
    -- Already measured, and the customer approved exactly that version: nothing left to measure.
    v_status := case when exists (select 1 from public.measurements where applied_version_id = v_quote.version_id)
      then 'measured' else 'approved' end;
  else
    update public.quotes set status = 'rejected' where id = p_quote;
    insert into public.quotes (request_id, version_id, markup_rate, vat_rate, discount_type, discount_value,
      range_low, range_high, subtotal, vat_amount, total, priced_at)
    values (p_request, v_quote.version_id, v_quote.markup_rate, v_quote.vat_rate, v_quote.discount_type,
      v_quote.discount_value, v_quote.range_low, v_quote.range_high, v_quote.subtotal, v_quote.vat_amount, v_quote.total, v_quote.priced_at)
    returning id into v_copy;
    insert into public.quote_lines (quote_id, position, wardrobe_id, kind, catalog_item_id, description,
      quantity, unit, unit_cost, computed_amount, amount)
    select v_copy, position, wardrobe_id, kind, catalog_item_id, description, quantity, unit, unit_cost,
      computed_amount, amount from public.quote_lines where quote_id = p_quote;
    v_status := 'waiting_carpenter';
  end if;
  update public.requests set status = v_status, change_note = p_note, waiting_customer_since = null,
    last_activity_at = now() where id = p_request;
  insert into public.request_events (request_id, type, from_status, to_status, actor)
  values (p_request, case when p_approve then 'approved' else 'change_requested' end, 'quote_sent', v_status, 'customer');
  return v_status;
end;
$$;

revoke execute on function public.outdated, public.save_version from public, anon, authenticated;
grant execute on function public.outdated, public.save_version to service_role;
