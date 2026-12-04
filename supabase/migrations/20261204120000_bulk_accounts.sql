-- Bulk accounts: resell AccsZone (https://accszone.com/api-docs) listings.
--
-- Customers pay from their naira wallet; the server buys from AccsZone with
-- the platform's USD balance and hands back the credentials. The wallet is
-- debited BEFORE the upstream purchase and refunded if it fails, the same
-- debit -> provider -> settle shape as text_verifications.
--
-- client_reference doubles as the AccsZone idempotency key, so an order whose
-- upstream call timed out can be retried safely: AccsZone replays the original
-- purchase instead of charging twice.

-- ---------------------------------------------------------------------------
-- 1) Pricing / feature settings (single row, edited from the admin panel)
-- ---------------------------------------------------------------------------

create table if not exists public.bulk_account_settings (
  id              smallint primary key default 1 check (id = 1),
  enabled         boolean not null default true,
  usd_ngn_rate    numeric(12, 2) not null default 1600 check (usd_ngn_rate > 0),
  markup_percent  numeric(6, 2)  not null default 40   check (markup_percent >= 0),
  flat_fee_ngn    numeric(12, 2) not null default 0    check (flat_fee_ngn >= 0),
  min_price_ngn   numeric(12, 2) not null default 0    check (min_price_ngn >= 0),
  hidden_category_ids integer[] not null default '{}',
  updated_by      uuid references auth.users (id) on delete set null,
  updated_at      timestamptz not null default now()
);

insert into public.bulk_account_settings (id) values (1)
on conflict (id) do nothing;

alter table public.bulk_account_settings enable row level security;

drop policy if exists "Admins can read bulk settings" on public.bulk_account_settings;
create policy "Admins can read bulk settings"
  on public.bulk_account_settings
  for select
  to authenticated
  using (exists (select 1 from public.admins a where a.user_id = auth.uid()));

-- ---------------------------------------------------------------------------
-- 2) Catalogue cache
--
-- AccsZone allows only 15 catalogue calls per minute for the whole account,
-- shared by every visitor. Serverless instances don't share memory, so the
-- cache lives here. Service role only — no policies.
-- ---------------------------------------------------------------------------

create table if not exists public.bulk_catalogue_cache (
  cache_key  text primary key,
  payload    jsonb not null,
  fetched_at timestamptz not null default now()
);

alter table public.bulk_catalogue_cache enable row level security;

-- ---------------------------------------------------------------------------
-- 3) Orders
-- ---------------------------------------------------------------------------

create table if not exists public.bulk_orders (
  id                  bigserial primary key,
  user_id             uuid not null references public.profiles (id) on delete cascade,
  client_reference    uuid not null unique,
  listing_id          integer not null,
  listing_slug        text,
  listing_title       text not null,
  category_title      text,
  subcategory_title   text,
  quantity            integer not null check (quantity > 0),
  unit_price_usd      numeric(12, 4) not null,
  expected_cost_usd   numeric(12, 4) not null,
  cost_usd            numeric(12, 4),
  amount_ngn          numeric(12, 2) not null check (amount_ngn > 0),
  status              text not null default 'pending' check (
    status in ('pending', 'processing', 'completed', 'refunded')
  ),
  provider_order_id   bigint,
  accounts            jsonb,
  error_message       text,
  provider_response   jsonb,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

comment on column public.bulk_orders.status is
  'pending: wallet debited, upstream call in flight. processing: upstream outcome unknown (timeout) — retry with the same client_reference. completed / refunded: final.';

create index if not exists bulk_orders_user_idx
  on public.bulk_orders (user_id, created_at desc);
create index if not exists bulk_orders_status_idx
  on public.bulk_orders (status);

alter table public.bulk_orders enable row level security;

drop policy if exists "Users can read own bulk orders" on public.bulk_orders;
create policy "Users can read own bulk orders"
  on public.bulk_orders
  for select
  to authenticated
  using (auth.uid() = user_id);

drop policy if exists "Admins can read all bulk orders" on public.bulk_orders;
create policy "Admins can read all bulk orders"
  on public.bulk_orders
  for select
  to authenticated
  using (exists (select 1 from public.admins a where a.user_id = auth.uid()));

-- ---------------------------------------------------------------------------
-- 4) Wallet / order-state functions (service role only)
-- ---------------------------------------------------------------------------

create or replace function public.bulk_order_debit(
  p_user_id           uuid,
  p_client_reference  uuid,
  p_listing_id        integer,
  p_listing_slug      text,
  p_listing_title     text,
  p_category_title    text,
  p_subcategory_title text,
  p_quantity          integer,
  p_unit_price_usd    numeric,
  p_amount_ngn        numeric
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_funds numeric;
  v_id    bigint;
begin
  if p_user_id is null then
    return jsonb_build_object('success', false, 'error', 'Missing user');
  end if;
  if p_quantity is null or p_quantity < 1 then
    return jsonb_build_object('success', false, 'error', 'Invalid quantity');
  end if;
  if p_amount_ngn is null or p_amount_ngn <= 0 then
    return jsonb_build_object('success', false, 'error', 'Invalid amount');
  end if;
  if exists (select 1 from public.bulk_orders where client_reference = p_client_reference) then
    return jsonb_build_object('success', false, 'error', 'Duplicate order reference');
  end if;

  select coalesce(funds, 0) into v_funds
    from public.profiles
   where id = p_user_id
     for update;

  if not found then
    return jsonb_build_object('success', false, 'error', 'Profile not found');
  end if;

  if v_funds < p_amount_ngn then
    return jsonb_build_object('success', false, 'error', 'Insufficient balance');
  end if;

  update public.profiles
     set funds = funds - p_amount_ngn,
         updated_at = now()
   where id = p_user_id;

  insert into public.bulk_orders (
    user_id, client_reference, listing_id, listing_slug, listing_title,
    category_title, subcategory_title, quantity, unit_price_usd,
    expected_cost_usd, amount_ngn, status
  ) values (
    p_user_id, p_client_reference, p_listing_id, p_listing_slug, p_listing_title,
    p_category_title, p_subcategory_title, p_quantity, p_unit_price_usd,
    p_unit_price_usd * p_quantity, p_amount_ngn, 'pending'
  )
  returning id into v_id;

  return jsonb_build_object(
    'success', true,
    'id', v_id,
    'new_balance', v_funds - p_amount_ngn
  );
end;
$$;

create or replace function public.bulk_order_complete(
  p_client_reference  uuid,
  p_provider_order_id bigint,
  p_cost_usd          numeric,
  p_accounts          jsonb,
  p_provider_response jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.bulk_orders
     set status = 'completed',
         provider_order_id = p_provider_order_id,
         cost_usd = p_cost_usd,
         accounts = p_accounts,
         provider_response = p_provider_response,
         error_message = null,
         updated_at = now()
   where client_reference = p_client_reference
     and status in ('pending', 'processing');

  if not found then
    return jsonb_build_object('success', false, 'error', 'Order not found or already final');
  end if;

  return jsonb_build_object('success', true);
end;
$$;

/** Upstream outcome unknown (timeout / network). Money stays held until retried. */
create or replace function public.bulk_order_mark_processing(
  p_client_reference uuid,
  p_error_message    text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.bulk_orders
     set status = 'processing',
         error_message = p_error_message,
         updated_at = now()
   where client_reference = p_client_reference
     and status in ('pending', 'processing');

  if not found then
    return jsonb_build_object('success', false, 'error', 'Order not found or already final');
  end if;
  return jsonb_build_object('success', true);
end;
$$;

create or replace function public.bulk_order_fail_and_refund(
  p_client_reference  uuid,
  p_error_message     text,
  p_provider_response jsonb default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_row public.bulk_orders%rowtype;
  v_balance numeric;
begin
  select * into v_row
    from public.bulk_orders
   where client_reference = p_client_reference
     for update;

  if not found then
    return jsonb_build_object('success', false, 'error', 'Order not found');
  end if;

  if v_row.status in ('refunded', 'completed') then
    return jsonb_build_object('success', false, 'error', 'Already final', 'status', v_row.status);
  end if;

  update public.profiles
     set funds = coalesce(funds, 0) + v_row.amount_ngn,
         updated_at = now()
   where id = v_row.user_id
  returning funds into v_balance;

  update public.bulk_orders
     set status = 'refunded',
         error_message = p_error_message,
         provider_response = coalesce(p_provider_response, provider_response),
         updated_at = now()
   where id = v_row.id;

  return jsonb_build_object(
    'success', true,
    'refunded', v_row.amount_ngn,
    'new_balance', v_balance
  );
end;
$$;

do $$
declare
  fn regprocedure;
begin
  foreach fn in array array[
    'public.bulk_order_debit(uuid,uuid,integer,text,text,text,text,integer,numeric,numeric)',
    'public.bulk_order_complete(uuid,bigint,numeric,jsonb,jsonb)',
    'public.bulk_order_mark_processing(uuid,text)',
    'public.bulk_order_fail_and_refund(uuid,text,jsonb)'
  ]::regprocedure[]
  loop
    execute format('revoke all on function %s from public, anon, authenticated', fn);
    execute format('grant execute on function %s to service_role', fn);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- 5) Admin permission resource
-- ---------------------------------------------------------------------------

insert into public.admin_resources (slug, name, description, sort_order) values
  ('bulk_accounts', 'Bulk Accounts', 'AccsZone reseller: balance, pricing and bulk orders', 75)
on conflict (slug) do update
  set name = excluded.name,
      description = excluded.description,
      sort_order = excluded.sort_order;
