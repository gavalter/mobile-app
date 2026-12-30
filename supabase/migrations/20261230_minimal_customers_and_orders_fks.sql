-- GAVALTER AI + GAVALTER Industrial Supplies Website
-- Minimal, Additive, Idempotent Migration for Existing Live Supabase DB
--
-- Scope (STRICTLY additive):
--   1. Creates public.customers (exact definition from supabase/schema.sql).
--   2. Adds nullable public.orders.lead_id UUID -> public.leads(id) ON DELETE SET NULL.
--   3. Adds nullable public.orders.customer_id UUID -> public.customers(id) ON DELETE SET NULL.
--   4. Adds indexes: idx_customers_lead_id, idx_orders_lead_id, idx_orders_customer_id.
--   5. Enables RLS on public.customers only and creates its 3 intended policies.
--
-- Does NOT:
--   - Drop, recreate, or truncate any existing table.
--   - Alter or overwrite existing order records, legacy columns, or Selar payment data.
--   - Drop or modify any RLS policy on any other table.
--   - Modify authentication, public.profiles, or role/enum definitions.
--   - Assign existing orders to invented leads or customers (new columns stay NULL).
--   - Use DROP TYPE ... CASCADE.

begin;

create extension if not exists "pgcrypto";

-- =============================================================================
-- 1) Prerequisite check: confirm public.leads.id is UUID (read-only check)
-- =============================================================================
do $$
declare
  leads_id_udt text;
  profiles_id_udt text;
begin
  select udt_name into leads_id_udt
  from information_schema.columns
  where table_schema = 'public' and table_name = 'leads' and column_name = 'id';

  if leads_id_udt is distinct from 'uuid' then
    raise exception 'Migration aborted safely: public.leads.id must exist as uuid (found: %).', coalesce(leads_id_udt, 'missing');
  end if;

  select udt_name into profiles_id_udt
  from information_schema.columns
  where table_schema = 'public' and table_name = 'profiles' and column_name = 'id';

  if profiles_id_udt is distinct from 'uuid' then
    raise exception 'Migration aborted safely: public.profiles.id must exist as uuid (found: %).', coalesce(profiles_id_udt, 'missing');
  end if;
end $$;

-- =============================================================================
-- 2) Create public.customers (exact definition from supabase/schema.sql)
-- =============================================================================
create table if not exists public.customers (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid references public.leads(id) on delete set null,
  company_name text not null,
  contact_name text not null default '',
  phone text not null default '',
  email text not null default '',
  location text not null default '',
  industry text not null default '',
  tax_id text not null default '',
  notes text not null default '',
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Defensive FK check in case public.customers already existed without the constraint
do $$
declare
  cust_lead_id_udt text;
begin
  select udt_name into cust_lead_id_udt
  from information_schema.columns
  where table_schema = 'public' and table_name = 'customers' and column_name = 'lead_id';

  if cust_lead_id_udt is null then
    alter table public.customers add column lead_id uuid;
    cust_lead_id_udt := 'uuid';
  elsif cust_lead_id_udt <> 'uuid' then
    raise exception 'Migration aborted safely: public.customers.lead_id is %, expected uuid.', cust_lead_id_udt;
  end if;

  if not exists (
    select 1
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    join pg_attribute att on att.attrelid = rel.oid and att.attnum = any(con.conkey)
    join pg_class frel on frel.oid = con.confrelid
    join pg_namespace fnsp on fnsp.oid = frel.relnamespace
    join pg_attribute fatt on fatt.attrelid = frel.oid and fatt.attnum = any(con.confkey)
    where con.contype = 'f'
      and nsp.nspname = 'public' and rel.relname = 'customers'
      and att.attname = 'lead_id'
      and fnsp.nspname = 'public' and frel.relname = 'leads'
      and fatt.attname = 'id'
  ) then
    alter table public.customers
      add constraint customers_lead_id_fkey
      foreign key (lead_id) references public.leads(id) on delete set null;
  end if;
end $$;

create index if not exists idx_customers_lead_id on public.customers(lead_id);

-- =============================================================================
-- 3) Enable RLS on public.customers & create its 3 intended policies only
-- =============================================================================
alter table public.customers enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'customers' and policyname = 'customers_select_team'
  ) then
    create policy "customers_select_team"
      on public.customers for select
      using (auth.uid() is not null);
  end if;

  if not exists (
    select 1 from pg_policies
    where schemaname = 'public' and tablename = 'customers' and policyname = 'customers_write_team'
  ) then
    create policy "customers_write_team"
      on public.customers for insert
      with check (auth.uid() is not null);
  end if;

  if to_regprocedure('public.is_admin()') is not null then
    if not exists (
      select 1 from pg_policies
      where schemaname = 'public' and tablename = 'customers' and policyname = 'customers_delete_admin'
    ) then
      create policy "customers_delete_admin"
        on public.customers for delete
        using (public.is_admin());
    end if;
  else
    raise notice 'Skipped policy customers_delete_admin: public.is_admin() does not exist.';
  end if;
end $$;

-- =============================================================================
-- 4) Add nullable public.orders.lead_id UUID -> public.leads(id) ON DELETE SET NULL
-- =============================================================================
do $$
declare
  orders_lead_id_udt text;
begin
  if to_regclass('public.orders') is null then
    raise exception 'Migration aborted safely: public.orders table does not exist.';
  end if;

  select udt_name into orders_lead_id_udt
  from information_schema.columns
  where table_schema = 'public' and table_name = 'orders' and column_name = 'lead_id';

  if orders_lead_id_udt is null then
    alter table public.orders add column lead_id uuid;
    orders_lead_id_udt := 'uuid';
  elsif orders_lead_id_udt <> 'uuid' then
    raise exception 'Migration aborted safely: public.orders.lead_id is %, expected uuid.', orders_lead_id_udt;
  end if;

  if not exists (
    select 1
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    join pg_attribute att on att.attrelid = rel.oid and att.attnum = any(con.conkey)
    join pg_class frel on frel.oid = con.confrelid
    join pg_namespace fnsp on fnsp.oid = frel.relnamespace
    join pg_attribute fatt on fatt.attrelid = frel.oid and fatt.attnum = any(con.confkey)
    where con.contype = 'f'
      and nsp.nspname = 'public' and rel.relname = 'orders'
      and att.attname = 'lead_id'
      and fnsp.nspname = 'public' and frel.relname = 'leads'
      and fatt.attname = 'id'
  ) then
    alter table public.orders
      add constraint orders_lead_id_fkey
      foreign key (lead_id) references public.leads(id) on delete set null;
  end if;

  create index if not exists idx_orders_lead_id on public.orders(lead_id);
end $$;

-- =============================================================================
-- 5) Add nullable public.orders.customer_id UUID -> public.customers(id) ON DELETE SET NULL
-- =============================================================================
do $$
declare
  orders_customer_id_udt text;
begin
  select udt_name into orders_customer_id_udt
  from information_schema.columns
  where table_schema = 'public' and table_name = 'orders' and column_name = 'customer_id';

  if orders_customer_id_udt is null then
    alter table public.orders add column customer_id uuid;
    orders_customer_id_udt := 'uuid';
  elsif orders_customer_id_udt <> 'uuid' then
    raise exception 'Migration aborted safely: public.orders.customer_id is %, expected uuid.', orders_customer_id_udt;
  end if;

  if not exists (
    select 1
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    join pg_attribute att on att.attrelid = rel.oid and att.attnum = any(con.conkey)
    join pg_class frel on frel.oid = con.confrelid
    join pg_namespace fnsp on fnsp.oid = frel.relnamespace
    join pg_attribute fatt on fatt.attrelid = frel.oid and fatt.attnum = any(con.confkey)
    where con.contype = 'f'
      and nsp.nspname = 'public' and rel.relname = 'orders'
      and att.attname = 'customer_id'
      and fnsp.nspname = 'public' and frel.relname = 'customers'
      and fatt.attname = 'id'
  ) then
    alter table public.orders
      add constraint orders_customer_id_fkey
      foreign key (customer_id) references public.customers(id) on delete set null;
  end if;

  create index if not exists idx_orders_customer_id on public.orders(customer_id);
end $$;

commit;
