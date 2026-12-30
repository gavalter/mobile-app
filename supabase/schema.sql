-- Gavalter AI — Supabase PostgreSQL Schema & Row-Level Security (RLS)
-- Apply in your Supabase project SQL Editor (safe to run idempotently where noted).

create extension if not exists "pgcrypto";

do $$ begin
  create type public.user_role as enum ('admin', 'sales');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.lead_stage as enum ('new', 'contacted', 'qualified', 'quoted', 'won', 'lost');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.log_type as enum ('note', 'call', 'followup', 'email', 'visit');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.supplier_status as enum ('unverified', 'pending', 'verified');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.order_status as enum ('quote', 'awaiting_payment', 'paid', 'dispatched', 'delivered', 'cancelled');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.delivery_status as enum ('pending', 'packing', 'dispatched', 'delivered');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.approval_status as enum ('pending', 'approved', 'rejected', 'executed');
exception when duplicate_object then null; end $$;

-- User profiles linked to auth.users
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null,
  email text not null unique,
  role public.user_role not null default 'sales',
  created_at timestamptz not null default now()
);

-- If upgrading an older deployment that had MFA columns, dropping them is optional and safe:
-- alter table public.profiles drop column if exists mfa_enabled;
-- alter table public.profiles drop column if exists mfa_verified_at;

-- Leads CRM
create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(),
  company_name text not null,
  contact_name text not null default '',
  phone text not null default '',
  email text not null default '',
  location text not null default '',
  industry text not null default '',
  source text not null default 'Manual entry',
  stage public.lead_stage not null default 'new',
  product_interest text not null default 'Handheld Inkjet Batch Printer',
  estimated_value_ugx bigint not null default 0 check (estimated_value_ugx >= 0),
  next_follow_up_at timestamptz,
  notes text not null default '',
  owner_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.lead_logs (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.leads(id) on delete cascade,
  log_type public.log_type not null default 'note',
  summary text not null,
  due_date timestamptz,
  completed boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

-- Products & Suppliers
create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  category text not null default '',
  sku text not null unique,
  is_lead_product boolean not null default false,
  unit_price_ugx bigint not null default 0 check (unit_price_ugx >= 0),
  supplier_cost_ugx bigint not null default 0 check (supplier_cost_ugx >= 0),
  delivery_cost_ugx bigint not null default 0 check (delivery_cost_ugx >= 0),
  supplier_name text not null default '',
  supplier_verification public.supplier_status not null default 'unverified',
  notes text not null default '',
  updated_at timestamptz not null default now()
);

-- Quotations, Orders, Payments & Logistics
create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  order_number text not null default '',
  lead_id uuid references public.leads(id) on delete set null,
  customer_name text not null default '',
  customer_phone text not null default '',
  customer_email text not null default '',
  product_id uuid references public.products(id) on delete set null,
  product_name text not null default '',
  quantity integer not null default 1 check (quantity > 0),
  unit_price_ugx bigint not null default 0 check (unit_price_ugx >= 0),
  delivery_fee_ugx bigint not null default 0 check (delivery_fee_ugx >= 0),
  amount_paid_ugx bigint not null default 0 check (amount_paid_ugx >= 0),
  payment_method text not null default '',
  payment_reference text not null default '',
  delivery_address text not null default '',
  delivery_status public.delivery_status not null default 'pending',
  status public.order_status not null default 'quote',
  notes text not null default '',
  approved_by uuid references public.profiles(id) on delete set null,
  approved_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Upgrade existing orders table if migrating from Phase 1
alter table public.orders add column if not exists order_number text not null default '';
alter table public.orders add column if not exists customer_name text not null default '';
alter table public.orders add column if not exists customer_phone text not null default '';
alter table public.orders add column if not exists customer_email text not null default '';
alter table public.orders add column if not exists product_name text not null default '';
alter table public.orders add column if not exists delivery_fee_ugx bigint not null default 0;
alter table public.orders add column if not exists amount_paid_ugx bigint not null default 0;
alter table public.orders add column if not exists payment_method text not null default '';
alter table public.orders add column if not exists payment_reference text not null default '';
alter table public.orders add column if not exists delivery_address text not null default '';
alter table public.orders add column if not exists delivery_status public.delivery_status not null default 'pending';
alter table public.orders add column if not exists notes text not null default '';
alter table public.orders add column if not exists approved_by uuid references public.profiles(id) on delete set null;
alter table public.orders add column if not exists approved_at timestamptz;

-- Shared website + GAVALTER AI compatibility:
-- Do NOT alter/drop existing website storefront columns if present on public.orders:
--   order_reference, customer_name, customer_email, customer_phone, selar_reference,
--   selar_transaction_id, payment_status, shipping_address, shipping_info,
--   shipping_cost, total_amount, order_number, product_id.
-- Ensure nullable lead_id exists on pre-existing orders tables without modifying existing rows.
alter table public.orders add column if not exists lead_id uuid references public.leads(id) on delete set null;

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'orders' and column_name = 'lead_id' and udt_name = 'uuid'
  ) and not exists (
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
end $$;

-- Human-in-the-loop Approval Requests for AI & sensitive actions
create table if not exists public.approval_requests (
  id uuid primary key default gen_random_uuid(),
  action_type text not null,
  title text not null,
  summary text not null default '',
  source text not null default 'user',
  payload jsonb not null default '{}'::jsonb,
  status public.approval_status not null default 'pending',
  requested_by uuid references public.profiles(id) on delete set null,
  requested_by_name text not null default '',
  reviewed_by uuid references public.profiles(id) on delete set null,
  reviewed_by_name text not null default '',
  review_note text not null default '',
  execution_result text not null default '',
  created_at timestamptz not null default now(),
  reviewed_at timestamptz
);

-- Business Settings (single row id = 'default')
create table if not exists public.business_settings (
  id text primary key default 'default',
  business_name text not null default 'GAVALTER Industrial Supplies',
  tagline text not null default 'Coding, sealing, filling & packaging equipment',
  location text not null default 'Kampala, Uganda',
  contact_email text not null default '',
  contact_phone text not null default '',
  currency text not null default 'UGX',
  quote_validity_days integer not null default 14 check (quote_validity_days > 0),
  payment_instructions text not null default '',
  delivery_policy text not null default '',
  updated_at timestamptz not null default now()
);

-- Audit Log (append-only)
create table if not exists public.audit_log (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid references public.profiles(id) on delete set null,
  actor_role public.user_role not null,
  action text not null,
  entity_type text not null,
  entity_id text not null,
  details text not null default '',
  created_at timestamptz not null default now()
);

-- Complete Business OS Tables (End-to-End Traceability)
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

create table if not exists public.suppliers (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  contact_person text not null default '',
  phone text not null default '',
  email text not null default '',
  country text not null default '',
  city text not null default '',
  categories text not null default '',
  lead_time_days integer not null default 0 check (lead_time_days >= 0),
  verification public.supplier_status not null default 'unverified',
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.supplier_quotes (
  id uuid primary key default gen_random_uuid(),
  reference_number text not null default '',
  supplier_id uuid references public.suppliers(id) on delete set null,
  supplier_name text not null default '',
  product_id uuid references public.products(id) on delete set null,
  product_name text not null default '',
  moq integer not null default 1 check (moq > 0),
  unit_cost_ugx bigint not null default 0 check (unit_cost_ugx >= 0),
  freight_cost_ugx bigint not null default 0 check (freight_cost_ugx >= 0),
  customs_tax_ugx bigint not null default 0 check (customs_tax_ugx >= 0),
  local_delivery_ugx bigint not null default 0 check (local_delivery_ugx >= 0),
  landed_unit_cost_ugx bigint not null default 0 check (landed_unit_cost_ugx >= 0),
  lead_time_days integer not null default 0 check (lead_time_days >= 0),
  valid_until timestamptz,
  status text not null default 'requested',
  notes text not null default '',
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  category text not null default 'operations',
  amount_ugx bigint not null default 0 check (amount_ugx >= 0),
  order_id uuid references public.orders(id) on delete set null,
  supplier_id uuid references public.suppliers(id) on delete set null,
  payment_method text not null default '',
  reference text not null default '',
  incurred_date timestamptz not null default now(),
  notes text not null default '',
  approved_by uuid references public.profiles(id) on delete set null,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.warranty_claims (
  id uuid primary key default gen_random_uuid(),
  ticket_number text not null default '',
  type text not null default 'warranty',
  status text not null default 'open',
  order_id uuid references public.orders(id) on delete set null,
  customer_id uuid references public.customers(id) on delete set null,
  customer_name text not null default '',
  product_id uuid references public.products(id) on delete set null,
  product_name text not null default '',
  serial_number text not null default '',
  issue_summary text not null,
  resolution_notes text not null default '',
  reported_at timestamptz not null default now(),
  resolved_at timestamptz,
  created_by uuid references public.profiles(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists public.sheet_sync_log (
  id uuid primary key default gen_random_uuid(),
  spreadsheet_id text not null,
  status text not null,
  synced_by text not null default '',
  tab_counts jsonb not null default '{}'::jsonb,
  error_message text not null default '',
  duration_ms integer not null default 0,
  created_at timestamptz not null default now()
);

-- Helper: check admin role
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin'
  );
$$;

-- Enable Row-Level Security
alter table public.profiles enable row level security;
alter table public.leads enable row level security;
alter table public.lead_logs enable row level security;
alter table public.products enable row level security;
alter table public.orders enable row level security;
alter table public.approval_requests enable row level security;
alter table public.business_settings enable row level security;
alter table public.audit_log enable row level security;
alter table public.customers enable row level security;
alter table public.suppliers enable row level security;
alter table public.supplier_quotes enable row level security;
alter table public.expenses enable row level security;
alter table public.warranty_claims enable row level security;
alter table public.sheet_sync_log enable row level security;

-- Drop existing policies safely so script is re-runnable
drop policy if exists "profiles_select_self_or_admin" on public.profiles;
drop policy if exists "profiles_update_admin" on public.profiles;
drop policy if exists "leads_select_team" on public.leads;
drop policy if exists "leads_insert_team" on public.leads;
drop policy if exists "leads_update_team" on public.leads;
drop policy if exists "leads_delete_admin" on public.leads;
drop policy if exists "lead_logs_all_team" on public.lead_logs;
drop policy if exists "lead_logs_select_team" on public.lead_logs;
drop policy if exists "lead_logs_insert_team" on public.lead_logs;
drop policy if exists "lead_logs_update_team" on public.lead_logs;
drop policy if exists "lead_logs_delete_admin" on public.lead_logs;
drop policy if exists "products_select_team" on public.products;
drop policy if exists "products_modify_admin" on public.products;
drop policy if exists "orders_select_team" on public.orders;
drop policy if exists "orders_write_team" on public.orders;
drop policy if exists "orders_update_team" on public.orders;
drop policy if exists "orders_delete_admin" on public.orders;
drop policy if exists "approvals_select_team" on public.approval_requests;
drop policy if exists "approvals_insert_team" on public.approval_requests;
drop policy if exists "approvals_update_admin" on public.approval_requests;
drop policy if exists "approvals_delete_admin" on public.approval_requests;
drop policy if exists "settings_select_team" on public.business_settings;
drop policy if exists "settings_modify_admin" on public.business_settings;
drop policy if exists "audit_insert_team" on public.audit_log;
drop policy if exists "audit_select_admin" on public.audit_log;

-- Profiles: users read own profile; admins read/update all
create policy "profiles_select_self_or_admin" on public.profiles
  for select using (id = auth.uid() or public.is_admin());
create policy "profiles_update_admin" on public.profiles
  for update using (public.is_admin());

-- Leads: authenticated team members read/insert/update; admins delete
create policy "leads_select_team" on public.leads
  for select using (auth.uid() is not null);
create policy "leads_insert_team" on public.leads
  for insert with check (auth.uid() is not null);
create policy "leads_update_team" on public.leads
  for update using (auth.uid() is not null);
create policy "leads_delete_admin" on public.leads
  for delete using (public.is_admin());

-- Lead logs: team reads/inserts/updates; ONLY admins delete (hardened from Phase 1)
create policy "lead_logs_select_team" on public.lead_logs
  for select using (auth.uid() is not null);
create policy "lead_logs_insert_team" on public.lead_logs
  for insert with check (auth.uid() is not null);
create policy "lead_logs_update_team" on public.lead_logs
  for update using (auth.uid() is not null);
create policy "lead_logs_delete_admin" on public.lead_logs
  for delete using (public.is_admin());

-- Products: team reads; admin edits
create policy "products_select_team" on public.products
  for select using (auth.uid() is not null);
create policy "products_modify_admin" on public.products
  for all using (public.is_admin()) with check (public.is_admin());

-- Orders: team reads/creates quotes; admin updates financial confirmations & deletes
create policy "orders_select_team" on public.orders
  for select using (auth.uid() is not null);
create policy "orders_write_team" on public.orders
  for insert with check (auth.uid() is not null);
create policy "orders_update_team" on public.orders
  for update using (public.is_admin());
create policy "orders_delete_admin" on public.orders
  for delete using (public.is_admin());

-- Approval requests: team reads/submits pending proposals; ONLY admins decide/execute
create policy "approvals_select_team" on public.approval_requests
  for select using (auth.uid() is not null);
create policy "approvals_insert_team" on public.approval_requests
  for insert with check (auth.uid() is not null and status = 'pending');
create policy "approvals_update_admin" on public.approval_requests
  for update using (public.is_admin());
create policy "approvals_delete_admin" on public.approval_requests
  for delete using (public.is_admin());

-- Business settings: team reads; admin updates
create policy "settings_select_team" on public.business_settings
  for select using (auth.uid() is not null);
create policy "settings_modify_admin" on public.business_settings
  for all using (public.is_admin()) with check (public.is_admin());

-- Audit log: append-only for authenticated users; read-only for admins
create policy "audit_insert_team" on public.audit_log
  for insert with check (auth.uid() is not null);
create policy "audit_select_admin" on public.audit_log
  for select using (public.is_admin());

-- Extended Business OS RLS policies
drop policy if exists "customers_select_team" on public.customers;
drop policy if exists "customers_write_team" on public.customers;
drop policy if exists "customers_delete_admin" on public.customers;
create policy "customers_select_team" on public.customers for select using (auth.uid() is not null);
create policy "customers_write_team" on public.customers for insert with check (auth.uid() is not null);
create policy "customers_delete_admin" on public.customers for delete using (public.is_admin());

drop policy if exists "suppliers_select_team" on public.suppliers;
drop policy if exists "suppliers_modify_admin" on public.suppliers;
create policy "suppliers_select_team" on public.suppliers for select using (auth.uid() is not null);
create policy "suppliers_modify_admin" on public.suppliers for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "supplier_quotes_select_team" on public.supplier_quotes;
drop policy if exists "supplier_quotes_modify_admin" on public.supplier_quotes;
create policy "supplier_quotes_select_team" on public.supplier_quotes for select using (auth.uid() is not null);
create policy "supplier_quotes_modify_admin" on public.supplier_quotes for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "expenses_select_admin" on public.expenses;
drop policy if exists "expenses_modify_admin" on public.expenses;
create policy "expenses_select_admin" on public.expenses for select using (public.is_admin());
create policy "expenses_modify_admin" on public.expenses for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "warranty_select_team" on public.warranty_claims;
drop policy if exists "warranty_insert_team" on public.warranty_claims;
drop policy if exists "warranty_update_team" on public.warranty_claims;
drop policy if exists "warranty_delete_admin" on public.warranty_claims;
create policy "warranty_select_team" on public.warranty_claims for select using (auth.uid() is not null);
create policy "warranty_insert_team" on public.warranty_claims for insert with check (auth.uid() is not null);
create policy "warranty_update_team" on public.warranty_claims for update using (auth.uid() is not null);
create policy "warranty_delete_admin" on public.warranty_claims for delete using (public.is_admin());

drop policy if exists "sheet_sync_select_admin" on public.sheet_sync_log;
drop policy if exists "sheet_sync_insert_admin" on public.sheet_sync_log;
create policy "sheet_sync_select_admin" on public.sheet_sync_log for select using (public.is_admin());
create policy "sheet_sync_insert_admin" on public.sheet_sync_log for insert with check (public.is_admin());

-- --- Master Completion Upgrade: Inventory, Customer FK, Security Policy & Sheet Config ---
alter table public.products add column if not exists stock_qty integer not null default 0 check (stock_qty >= 0);
alter table public.products add column if not exists low_stock_threshold integer not null default 2 check (low_stock_threshold >= 0);
alter table public.orders add column if not exists customer_id uuid references public.customers(id) on delete set null;

create table if not exists public.business_security_policy (
  id text primary key default 'default',
  session_timeout_minutes integer not null default 10080 check (session_timeout_minutes >= 15),
  updated_at timestamptz not null default now()
);
-- Legacy column drop (optional when upgrading from older deployments):
-- alter table public.business_security_policy drop column if exists require_mfa;

create table if not exists public.sheet_sync_config (
  id text primary key default 'default',
  spreadsheet_id text not null default '',
  spreadsheet_title text not null default 'GAVALTER AI Master Sync',
  spreadsheet_url text not null default '',
  auto_sync_enabled boolean not null default false,
  last_synced_at timestamptz,
  last_test_at timestamptz,
  last_test_ok boolean not null default false,
  last_error text not null default '',
  tab_counts jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.business_security_policy enable row level security;
alter table public.sheet_sync_config enable row level security;

drop policy if exists "sec_policy_select_team" on public.business_security_policy;
drop policy if exists "sec_policy_modify_admin" on public.business_security_policy;
create policy "sec_policy_select_team" on public.business_security_policy for select using (auth.uid() is not null);
create policy "sec_policy_modify_admin" on public.business_security_policy for all using (public.is_admin()) with check (public.is_admin());

drop policy if exists "sheet_cfg_select_admin" on public.sheet_sync_config;
drop policy if exists "sheet_cfg_modify_admin" on public.sheet_sync_config;
create policy "sheet_cfg_select_admin" on public.sheet_sync_config for select using (public.is_admin());
create policy "sheet_cfg_modify_admin" on public.sheet_sync_config for all using (public.is_admin()) with check (public.is_admin());

-- Helpful indexes for end-to-end traceability & fast sync queries
-- Each index is guarded so existing tables missing an optional/upgrade column never throw ERROR 42703.
do $$
declare
  idx record;
begin
  for idx in
    select * from (values
      ('idx_leads_updated_at',       'leads',           'updated_at',  'updated_at desc'),
      ('idx_lead_logs_lead_id',      'lead_logs',       'lead_id',     'lead_id'),
      ('idx_customers_lead_id',      'customers',       'lead_id',     'lead_id'),
      ('idx_orders_lead_id',         'orders',          'lead_id',     'lead_id'),
      ('idx_orders_customer_id',     'orders',          'customer_id', 'customer_id'),
      ('idx_expenses_order_id',      'expenses',        'order_id',    'order_id'),
      ('idx_warranty_order_id',      'warranty_claims', 'order_id',    'order_id'),
      ('idx_warranty_customer_id',   'warranty_claims', 'customer_id', 'customer_id'),
      ('idx_audit_created_at',       'audit_log',       'created_at',  'created_at desc')
    ) as v(index_name, table_name, column_name, index_expr)
  loop
    if exists (
      select 1 from information_schema.columns
      where table_schema = 'public'
        and table_name = idx.table_name
        and column_name = idx.column_name
    ) then
      execute format(
        'create index if not exists %I on public.%I (%s)',
        idx.index_name,
        idx.table_name,
        idx.index_expr
      );
    else
      raise notice 'Skipped index %: public.% does not have column %.', idx.index_name, idx.table_name, idx.column_name;
    end if;
  end loop;
end $$;
