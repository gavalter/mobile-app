-- GAVALTER AI + GAVALTER Industrial Supplies Website
-- Additive, Idempotent Compatibility Migration:
--   1. Creates missing public.customers table (matching app code & schema.sql).
--   2. Adds nullable public.orders.lead_id UUID -> public.leads(id) (if missing).
--   3. Adds nullable public.orders.customer_id UUID -> public.customers(id) (if missing).
--   4. Adds guarded indexes & public.customers RLS policies without altering other tables.
--
-- Safety guarantees:
--   - Does NOT drop, truncate, or recreate any existing table.
--   - Does NOT alter, rename, or remove any existing website/Selar columns on public.orders
--     (order_reference, customer_name, customer_email, customer_phone, selar_reference,
--      selar_transaction_id, payment_status, shipping_address, shipping_info,
--      shipping_cost, total_amount, order_number, product_id).
--   - Does NOT assign existing orders to invented leads or customers (new columns stay NULL).
--   - Does NOT touch auth credentials, user_role enum, or DROP TYPE ... CASCADE.
--   - Keeps only 'admin' and 'sales' roles and preserves evans@gavalter.store as 'admin'.
--   - Safe to re-run multiple times in the Supabase SQL Editor.

begin;

create extension if not exists "pgcrypto";

-- =============================================================================
-- Step 1: Verify prerequisite UUID primary keys before creating references
-- =============================================================================
do $$
declare
  leads_id_type text;
  profiles_id_type text;
begin
  select udt_name into leads_id_type
  from information_schema.columns
  where table_schema = 'public' and table_name = 'leads' and column_name = 'id';

  if leads_id_type is distinct from 'uuid' then
    raise exception 'Aborting safely: public.leads.id must exist as uuid (found: %).', coalesce(leads_id_type, 'missing');
  end if;

  select udt_name into profiles_id_type
  from information_schema.columns
  where table_schema = 'public' and table_name = 'profiles' and column_name = 'id';

  if profiles_id_type is distinct from 'uuid' then
    raise exception 'Aborting safely: public.profiles.id must exist as uuid (found: %).', coalesce(profiles_id_type, 'missing');
  end if;
end $$;

-- =============================================================================
-- Step 2: Create missing public.customers table (matches schema.sql & supabase-os.ts)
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

-- Defensive guard if public.customers already existed without lead_id or FK
do $$
begin
  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'customers' and column_name = 'lead_id'
  ) then
    alter table public.customers add column lead_id uuid;
  end if;

  if not exists (
    select 1
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    join pg_attribute att on att.attrelid = rel.oid and att.attnum = any(con.conkey)
    join pg_class frel on frel.oid = con.confrelid
    join pg_namespace fnsp on fnsp.oid = frel.relnamespace
    where con.contype = 'f'
      and nsp.nspname = 'public' and rel.relname = 'customers'
      and att.attname = 'lead_id'
      and fnsp.nspname = 'public' and frel.relname = 'leads'
  ) then
    alter table public.customers
      add constraint customers_lead_id_fkey
      foreign key (lead_id) references public.leads(id) on delete set null;
  end if;
end $$;

create index if not exists idx_customers_lead_id on public.customers(lead_id);

-- =============================================================================
-- Step 3: Enable RLS & create missing policies on public.customers only
--         (preserves every existing policy on all other tables untouched)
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
    raise notice 'Skipped customers_delete_admin policy: public.is_admin() not found.';
  end if;
end $$;

-- =============================================================================
-- Step 4: Add nullable public.orders.lead_id UUID + FK to public.leads(id)
--         Existing website orders remain completely untouched (lead_id = NULL)
-- =============================================================================
do $$
declare
  orders_exists boolean;
  orders_lead_id_type text;
begin
  orders_exists := (to_regclass('public.orders') is not null);
  if not orders_exists then
    raise notice 'public.orders not found; skipping orders.lead_id and orders.customer_id additions.';
    return;
  end if;

  select udt_name into orders_lead_id_type
  from information_schema.columns
  where table_schema = 'public' and table_name = 'orders' and column_name = 'lead_id';

  if orders_lead_id_type is null then
    alter table public.orders add column lead_id uuid;
    orders_lead_id_type := 'uuid';
  elsif orders_lead_id_type <> 'uuid' then
    raise exception 'Aborting safely: existing public.orders.lead_id is type %, expected uuid.', orders_lead_id_type;
  end if;

  if not exists (
    select 1
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    join pg_attribute att on att.attrelid = rel.oid and att.attnum = any(con.conkey)
    join pg_class frel on frel.oid = con.confrelid
    join pg_namespace fnsp on fnsp.oid = frel.relnamespace
    where con.contype = 'f'
      and nsp.nspname = 'public' and rel.relname = 'orders'
      and att.attname = 'lead_id'
      and fnsp.nspname = 'public' and frel.relname = 'leads'
  ) then
    alter table public.orders
      add constraint orders_lead_id_fkey
      foreign key (lead_id) references public.leads(id) on delete set null;
  end if;

  create index if not exists idx_orders_lead_id on public.orders(lead_id);
end $$;

-- =============================================================================
-- Step 5: Add nullable public.orders.customer_id UUID + FK to public.customers(id)
--         Matches schema.sql line 446; existing website orders stay NULL
-- =============================================================================
do $$
declare
  orders_customer_id_type text;
begin
  if to_regclass('public.orders') is null or to_regclass('public.customers') is null then
    return;
  end if;

  select udt_name into orders_customer_id_type
  from information_schema.columns
  where table_schema = 'public' and table_name = 'orders' and column_name = 'customer_id';

  if orders_customer_id_type is null then
    alter table public.orders add column customer_id uuid;
    orders_customer_id_type := 'uuid';
  elsif orders_customer_id_type <> 'uuid' then
    raise exception 'Aborting safely: existing public.orders.customer_id is type %, expected uuid.', orders_customer_id_type;
  end if;

  if not exists (
    select 1
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace nsp on nsp.oid = rel.relnamespace
    join pg_attribute att on att.attrelid = rel.oid and att.attnum = any(con.conkey)
    join pg_class frel on frel.oid = con.confrelid
    join pg_namespace fnsp on fnsp.oid = frel.relnamespace
    where con.contype = 'f'
      and nsp.nspname = 'public' and rel.relname = 'orders'
      and att.attname = 'customer_id'
      and fnsp.nspname = 'public' and frel.relname = 'customers'
  ) then
    alter table public.orders
      add constraint orders_customer_id_fkey
      foreign key (customer_id) references public.customers(id) on delete set null;
  end if;

  create index if not exists idx_orders_customer_id on public.orders(customer_id);
end $$;

-- =============================================================================
-- Step 6: Guarded preservation of evans@gavalter.store as 'admin' (no cred changes)
-- =============================================================================
do $$
declare
  role_udt text;
  has_email boolean;
begin
  select udt_name into role_udt
  from information_schema.columns
  where table_schema = 'public' and table_name = 'profiles' and column_name = 'role';

  select exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'email'
  ) into has_email;

  if role_udt = 'user_role' and has_email then
    update public.profiles
    set role = 'admin'::public.user_role
    where lower(email) = 'evans@gavalter.store'
      and role is distinct from 'admin'::public.user_role;
  elsif role_udt in ('text', 'varchar', 'bpchar') and has_email then
    update public.profiles
    set role = 'admin'
    where lower(email) = 'evans@gavalter.store'
      and role is distinct from 'admin';
  end if;
end $$;

commit;
