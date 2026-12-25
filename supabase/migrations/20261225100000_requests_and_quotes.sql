-- Tables for docs/DATA-MODEL.md that the customer flow needs. Money is in shekels, sizes in millimetres.

create table public.settings (
  id smallint primary key default 1 check (id = 1), -- one row only
  created_at timestamptz not null default now(),
  hourly_rate numeric(10, 2) not null check (hourly_rate >= 0),
  base_hours numeric(6, 2) not null check (base_hours >= 0),
  hours_per_front_sqm numeric(6, 2) not null check (hours_per_front_sqm >= 0),
  hours_per_drawer numeric(6, 2) not null check (hours_per_drawer >= 0),
  markup_rate numeric(5, 4) not null check (markup_rate between 0 and 1),
  waste_rate numeric(5, 4) not null check (waste_rate between 0 and 1),
  vat_rate numeric(5, 4) not null check (vat_rate between 0 and 1),
  range_rate numeric(5, 4) not null check (range_rate >= 0 and range_rate < 1),
  delivery_and_install numeric(10, 2) not null check (delivery_and_install >= 0),
  limits_mm jsonb not null,
  quote_valid_days smallint not null default 14 check (quote_valid_days > 0),
  prices_approved_at timestamptz -- empty: customers must not see a price
);

create table public.catalog_items (
  id text primary key,
  created_at timestamptz not null default now(),
  category text not null check (category in ('body', 'back', 'front', 'hardware')),
  name text not null,
  unit text not null,
  price numeric(10, 2) not null check (price > 0),
  material text,
  color text,
  thickness_mm smallint check (thickness_mm > 0),
  hardware_kind text check (hardware_kind in ('sliding_door', 'hinged_door', 'drawer', 'rail')),
  tier text check (tier in ('basic', 'soft')),
  manufacturer text,
  model text,
  active boolean not null default true,
  check (unit = case when category = 'hardware' then 'unit' else 'sqm' end),
  check ((category = 'hardware') = (hardware_kind is not null))
);

create table public.requests (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  status text not null default 'draft' check (status in (
    'draft', 'waiting_carpenter', 'quote_sent', 'approved', 'measured', 'ready_for_production',
    'in_production', 'ready_to_install', 'installed', 'closed_lost')),
  draft_design jsonb not null,
  link_version integer not null default 1,
  contact_name text,
  phone text,
  city text,
  floor smallint,
  has_elevator boolean,
  customer_notes text,
  needs_call_reason text,
  waiting_customer_since timestamptz,
  last_activity_at timestamptz not null default now(),
  closed_at timestamptz,
  lost_reason text,
  lost_note text,
  check (status = 'draft' or (contact_name is not null and phone is not null and city is not null
    and floor is not null and has_elevator is not null) or closed_at is not null),
  check (status <> 'closed_lost' or lost_reason is not null)
);
create index requests_board on public.requests (status, last_activity_at);

create table public.design_versions (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  request_id uuid not null references public.requests on delete cascade,
  number integer not null check (number > 0),
  reason text not null check (reason in ('customer_sent', 'carpenter_edit', 'measurement')),
  created_by text not null check (created_by in ('customer', 'carpenter')),
  design jsonb not null,
  unique (request_id, number)
);

create table public.quotes (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  request_id uuid not null references public.requests on delete cascade,
  version_id uuid not null references public.design_versions on delete cascade,
  status text not null default 'draft' check (status in ('draft', 'sent', 'approved', 'rejected', 'replaced')),
  markup_rate numeric(5, 4) not null,
  vat_rate numeric(5, 4) not null,
  discount_type text check (discount_type in ('amount', 'percent')),
  discount_value numeric(10, 2) check (discount_value > 0),
  range_low integer not null,
  range_high integer not null,
  subtotal numeric(10, 2) not null,
  vat_amount numeric(10, 2) not null,
  total numeric(10, 2) not null,
  valid_until date,
  sent_at timestamptz,
  approved_at timestamptz,
  check ((discount_type is null) = (discount_value is null)),
  check (total = subtotal + vat_amount)
);
create index quotes_request on public.quotes (request_id);
create index quotes_version on public.quotes (version_id);
create unique index quotes_one_approved on public.quotes (request_id) where status = 'approved';

create table public.quote_lines (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  quote_id uuid not null references public.quotes on delete cascade,
  position smallint not null,
  wardrobe_id text,
  kind text not null check (kind in ('body', 'back', 'front', 'hardware', 'labor', 'delivery', 'custom')),
  catalog_item_id text references public.catalog_items,
  description text not null,
  quantity numeric(12, 6) not null,
  unit text not null check (unit in ('sqm', 'unit', 'hour')),
  unit_cost numeric(10, 2) not null,
  computed_amount numeric(10, 2),
  amount numeric(10, 2) not null,
  unique (quote_id, position)
);
create index quote_lines_item on public.quote_lines (catalog_item_id);

create table public.request_events (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  request_id uuid not null references public.requests on delete cascade,
  type text not null,
  from_status text,
  to_status text,
  actor text not null check (actor in ('customer', 'carpenter', 'system'))
);
create index request_events_request on public.request_events (request_id, created_at);

-- Sending a request creates the version, its quote and the log together, or nothing at all.
create function public.submit_request(p_request uuid, p_contact jsonb, p_design jsonb, p_quote jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_request public.requests;
  v_number integer;
  v_version uuid;
  v_quote uuid;
begin
  select * into v_request from public.requests where id = p_request for update;
  if v_request.status is distinct from 'draft' then
    raise exception 'already_submitted' using errcode = 'P0001';
  end if;
  -- The price was computed from p_design. If the draft changed since, that price is wrong.
  if v_request.draft_design <> p_design then
    raise exception 'draft_changed' using errcode = 'P0001';
  end if;

  select coalesce(max(number), 0) + 1 into v_number
  from public.design_versions where request_id = p_request;

  insert into public.design_versions (request_id, number, reason, created_by, design)
  values (p_request, v_number, 'customer_sent', 'customer', p_design)
  returning id into v_version;

  insert into public.quotes (request_id, version_id, markup_rate, vat_rate, range_low, range_high,
    subtotal, vat_amount, total)
  select p_request, v_version, q.markup_rate, q.vat_rate, q.range_low, q.range_high,
    q.subtotal, q.vat_amount, q.total
  from jsonb_populate_record(null::public.quotes, p_quote) q
  returning id into v_quote;

  insert into public.quote_lines (quote_id, position, wardrobe_id, kind, catalog_item_id, description,
    quantity, unit, unit_cost, computed_amount, amount)
  select v_quote, l.position, l.wardrobe_id, l.kind, l.catalog_item_id, l.description,
    l.quantity, l.unit, l.unit_cost, l.computed_amount, l.amount
  from jsonb_populate_recordset(null::public.quote_lines, p_quote -> 'lines') l;

  update public.requests set
    status = 'waiting_carpenter',
    contact_name = p_contact ->> 'contact_name',
    phone = p_contact ->> 'phone',
    city = p_contact ->> 'city',
    floor = (p_contact ->> 'floor')::smallint,
    has_elevator = (p_contact ->> 'has_elevator')::boolean,
    customer_notes = p_contact ->> 'customer_notes',
    last_activity_at = now()
  where id = p_request;

  insert into public.request_events (request_id, type, from_status, to_status, actor)
  values (p_request, 'submitted', 'draft', 'waiting_carpenter', 'customer');

  return v_number;
end;
$$;

-- Only the backend may reach the data. Row level security without policies blocks everyone else.
alter table public.settings enable row level security;
alter table public.catalog_items enable row level security;
alter table public.requests enable row level security;
alter table public.design_versions enable row level security;
alter table public.quotes enable row level security;
alter table public.quote_lines enable row level security;
alter table public.request_events enable row level security;

revoke all on all tables in schema public from anon, authenticated;
revoke execute on function public.submit_request from public, anon, authenticated;
grant select, insert, update on all tables in schema public to service_role;
grant execute on function public.submit_request to service_role;
