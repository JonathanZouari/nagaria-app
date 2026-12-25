-- The carpenter's side: corrections, sending, the customer's decision, measuring and production.

alter table public.requests add column change_note text; -- what the customer asked to change

create table public.measurements (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  request_id uuid not null references public.requests on delete cascade,
  wardrobe_id text not null,
  width_mm integer not null check (width_mm > 0),
  height_mm integer not null check (height_mm > 0),
  depth_mm integer not null check (depth_mm > 0),
  note text,
  applied_version_id uuid not null references public.design_versions on delete cascade
);
create index measurements_request on public.measurements (request_id);
create index measurements_version on public.measurements (applied_version_id);

create function public.insert_quote_lines(p_quote uuid, p_lines jsonb)
returns void language sql security invoker set search_path = '' as $$
  insert into public.quote_lines (quote_id, position, wardrobe_id, kind, catalog_item_id, description,
    quantity, unit, unit_cost, computed_amount, amount)
  select p_quote, l.position, l.wardrobe_id, l.kind, l.catalog_item_id, l.description,
    l.quantity, l.unit, l.unit_cost, l.computed_amount, l.amount
  from jsonb_populate_recordset(null::public.quote_lines, p_lines) l;
$$;

-- A correction never edits a version or a sent quote. It adds new ones and marks the old quote replaced.
-- With p_measured the sizes are the measured ones, and p_quote is empty when nothing changed.
create function public.save_version(
  p_request uuid, p_seen text, p_reason text, p_design jsonb, p_quote jsonb, p_measured jsonb default null)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_status text;
  v_version uuid;
  v_quote uuid;
begin
  select status into v_status from public.requests where id = p_request for update;
  if v_status is distinct from p_seen
    or v_status not in ('waiting_carpenter', 'quote_sent', 'approved', 'measured')
    or (p_measured is not null and v_status <> 'approved') then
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
      subtotal, vat_amount, total)
    select p_request, v_version, q.markup_rate, q.vat_rate, q.range_low, q.range_high,
      q.subtotal, q.vat_amount, q.total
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

create function public.update_quote(p_quote uuid, p_totals jsonb, p_lines jsonb)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  update public.quotes q set
    subtotal = t.subtotal, vat_amount = t.vat_amount, total = t.total,
    discount_type = t.discount_type, discount_value = t.discount_value
  from jsonb_populate_record(null::public.quotes, p_totals) t
  where q.id = p_quote and q.status = 'draft';
  if not found then
    raise exception 'quote_locked' using errcode = 'P0001';
  end if;
  delete from public.quote_lines where quote_id = p_quote;
  perform public.insert_quote_lines(p_quote, p_lines);
end;
$$;

-- p_total is what the carpenter saw. A price edited in another tab is not sent by mistake.
create function public.send_quote(p_quote uuid, p_total numeric)
returns void language plpgsql security invoker set search_path = '' as $$
declare
  v_request uuid;
begin
  select request_id into v_request from public.quotes where id = p_quote;
  perform 1 from public.requests where id = v_request and status = 'waiting_carpenter' for update;
  if not found then
    raise exception 'changed_meanwhile' using errcode = 'P0001';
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

-- The customer approves, or asks for a change and the carpenter gets a copy of the quote to correct.
create function public.decide_quote(p_request uuid, p_quote uuid, p_approve boolean, p_note text)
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
      range_low, range_high, subtotal, vat_amount, total)
    values (p_request, v_quote.version_id, v_quote.markup_rate, v_quote.vat_rate, v_quote.discount_type,
      v_quote.discount_value, v_quote.range_low, v_quote.range_high, v_quote.subtotal, v_quote.vat_amount, v_quote.total)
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

create function public.set_status(p_request uuid, p_from text, p_to text, p_reason text, p_note text)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  perform 1 from public.requests where id = p_request and status = p_from for update;
  if not found then
    raise exception 'changed_meanwhile' using errcode = 'P0001';
  end if;
  -- Production starts only from sizes that were measured and approved by the customer.
  if p_to = 'ready_for_production' and not exists (
    select 1 from public.quotes q join public.measurements m on m.applied_version_id = q.version_id
    where q.request_id = p_request and q.status = 'approved') then
    raise exception 'not_measured' using errcode = 'P0001';
  end if;
  update public.requests set status = p_to, lost_reason = p_reason, lost_note = p_note, last_activity_at = now(),
    closed_at = case when p_to in ('installed', 'closed_lost') then now() end
  where id = p_request;
  insert into public.request_events (request_id, type, from_status, to_status, actor)
  values (p_request, 'status', p_from, p_to, 'carpenter');
end;
$$;

-- On the customer's request. Prices stay, without anything that says whose they were.
create function public.delete_personal_data(p_request uuid)
returns void language plpgsql security invoker set search_path = '' as $$
begin
  delete from public.requests where id = p_request and status = 'draft';
  if found then return; end if;
  update public.requests set contact_name = null, phone = null, city = null, floor = null, has_elevator = null,
    customer_notes = null, change_note = null, lost_note = null, needs_call_reason = null,
    link_version = link_version + 1
  where id = p_request and closed_at is not null;
  if not found then
    raise exception 'still_open' using errcode = 'P0001';
  end if;
  delete from public.conversations where request_id = p_request;
  update public.measurements set note = null where request_id = p_request;
  insert into public.request_events (request_id, type, actor) values (p_request, 'personal_data_deleted', 'carpenter');
end;
$$;

alter table public.measurements enable row level security;
revoke all on public.measurements from anon, authenticated;
grant select, insert, update on public.measurements to service_role;
grant delete on public.quote_lines to service_role;
revoke execute on function public.insert_quote_lines, public.save_version, public.update_quote, public.send_quote,
  public.decide_quote, public.set_status, public.delete_personal_data from public, anon, authenticated;
grant execute on function public.insert_quote_lines, public.save_version, public.update_quote, public.send_quote,
  public.decide_quote, public.set_status, public.delete_personal_data to service_role;
