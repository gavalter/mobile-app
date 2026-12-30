-- GAVALTER AI — Corrected, Idempotent Migration: Remove 'super_admin' Role
-- Consolidates roles to exactly two values: ('admin', 'sales').
--
-- IMPORTANT DIAGNOSTIC NOTE (ERROR 42703: column "lead_id" does not exist):
-- This migration does NOT reference, alter, or depend on "lead_id".
-- That error originates from /supabase/schema.sql (lines 485–487) when run
-- against an existing database where one of public.lead_logs, public.customers,
-- or public.orders already existed without a "lead_id" column:
--   - create index if not exists idx_lead_logs_lead_id on public.lead_logs(lead_id);
--   - create index if not exists idx_customers_lead_id on public.customers(lead_id);
--   - create index if not exists idx_orders_lead_id    on public.orders(lead_id);
--
-- Safety guarantees:
--   - Preserves ALL existing tables, website data, customer records & relationships.
--   - Does NOT drop tables, truncate rows, or use DROP TYPE ... CASCADE.
--   - Dynamically inspects pg_catalog / information_schema before every change.
--   - Dynamically migrates every column typed public.user_role (preserving NULLs & defaults).
--   - Preserves all existing RLS policies and security functions (aborts safely on unexpected deps).
--   - Keeps evans@gavalter.store as 'admin' (when public.profiles has email & role columns).
--   - Fully transactional and safe to re-run multiple times.

begin;

-- =============================================================================
-- Step 1: Safely remove legacy 'super_admin' policy/function (no silent drops)
-- =============================================================================
do $$
declare
  unexpected_policies text;
begin
  -- Drop legacy policy only if the table exists
  if to_regclass('public.business_security_policy') is not null then
    drop policy if exists "sec_policy_modify_super_admin" on public.business_security_policy;
  end if;

  -- Refuse to proceed if any OTHER RLS policy still references super_admin / is_super_admin()
  -- so we never silently drop or break existing RLS policies.
  select string_agg(format('%I.%I.%I', schemaname, tablename, policyname), ', ' order by schemaname, tablename, policyname)
    into unexpected_policies
  from pg_policies
  where coalesce(qual, '') ~* '(is_super_admin|super_admin)'
     or coalesce(with_check, '') ~* '(is_super_admin|super_admin)';

  if unexpected_policies is not null then
    raise exception
      'Aborting migration safely: existing RLS policy/policies still reference super_admin or is_super_admin(): %. Update those policies to use public.is_admin() first.',
      unexpected_policies;
  end if;

  drop function if exists public.is_super_admin();
end $$;

-- =============================================================================
-- Step 2: Dynamically swap enum public.user_role -> ('admin', 'sales')
--         Inspects actual existing tables/columns/defaults before altering.
-- =============================================================================
do $$
declare
  has_enum boolean;
  has_legacy_role boolean;
  has_profiles_id_role boolean;
  target_cols jsonb;
  saved_defaults jsonb;
  col_rec jsonb;
  restored_default text;
begin
  select exists (
    select 1
    from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'public'
      and t.typname = 'user_role'
      and t.typtype = 'e'
  ) into has_enum;

  if not has_enum then
    raise notice 'Enum public.user_role not found; skipping enum swap.';
    return;
  end if;

  select exists (
    select 1
    from pg_enum e
    join pg_type t on t.oid = e.enumtypid
    join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'public'
      and t.typname = 'user_role'
      and e.enumlabel = 'super_admin'
  ) into has_legacy_role;

  if not has_legacy_role then
    raise notice 'Enum public.user_role already excludes ''super_admin''; skipping enum swap.';
    return;
  end if;

  -- Check whether public.profiles actually has both id and role columns
  select (
    exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'profiles' and column_name = 'id'
    )
    and exists (
      select 1 from information_schema.columns
      where table_schema = 'public' and table_name = 'profiles' and column_name = 'role'
    )
  ) into has_profiles_id_role;

  -- Collect ALL real table columns (regular & partitioned) typed public.user_role
  select coalesce(jsonb_agg(jsonb_build_object(
    'schema_name', n.nspname,
    'table_name', c.relname,
    'column_name', a.attname,
    'has_default', (d.adbin is not null)
  ) order by n.nspname, c.relname, a.attname), '[]'::jsonb)
    into target_cols
  from pg_attribute a
  join pg_class c on c.oid = a.attrelid
  join pg_namespace n on n.oid = c.relnamespace
  join pg_type t on t.oid = a.atttypid
  join pg_namespace tn on tn.oid = t.typnamespace
  left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
  where tn.nspname = 'public'
    and t.typname = 'user_role'
    and c.relkind in ('r', 'p')
    and a.attnum > 0
    and not a.attisdropped;

  -- Save existing column defaults before altering column types
  select coalesce(jsonb_agg(jsonb_build_object(
    'schema_name', n.nspname,
    'table_name', c.relname,
    'column_name', a.attname,
    'default_expr', pg_get_expr(d.adbin, d.adrelid)
  ) order by n.nspname, c.relname, a.attname), '[]'::jsonb)
    into saved_defaults
  from pg_attribute a
  join pg_class c on c.oid = a.attrelid
  join pg_namespace n on n.oid = c.relnamespace
  join pg_type t on t.oid = a.atttypid
  join pg_namespace tn on tn.oid = t.typnamespace
  join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
  where tn.nspname = 'public'
    and t.typname = 'user_role'
    and c.relkind in ('r', 'p')
    and a.attnum > 0
    and not a.attisdropped;

  -- Create clean replacement enum with only ('admin', 'sales')
  if exists (
    select 1
    from pg_type t
    join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'public' and t.typname = 'user_role_2role_tmp'
  ) then
    raise exception 'Aborting safely: temporary type name public.user_role_2role_tmp already exists.';
  end if;

  create type public.user_role_2role_tmp as enum ('admin', 'sales');

  -- Avoid enum literal mismatch inside public.is_admin() during column type conversion
  if has_profiles_id_role then
    create or replace function public.is_admin()
    returns boolean
    language sql
    stable
    security definer
    set search_path = public
    as $fn$
      select exists (
        select 1 from public.profiles
        where id = auth.uid() and role::text in ('admin', 'super_admin')
      );
    $fn$;
  end if;

  -- Drop defaults, convert every column typed public.user_role in place (preserving NULLs)
  for col_rec in select * from jsonb_array_elements(target_cols) loop
    if (col_rec->>'has_default')::boolean then
      execute format(
        'alter table %I.%I alter column %I drop default',
        col_rec->>'schema_name',
        col_rec->>'table_name',
        col_rec->>'column_name'
      );
    end if;

    execute format(
      'alter table %I.%I alter column %I type public.user_role_2role_tmp using (
         case
           when %3$I is null then null::public.user_role_2role_tmp
           when %3$I::text in (''super_admin'', ''admin'') then ''admin''::public.user_role_2role_tmp
           else ''sales''::public.user_role_2role_tmp
         end
       )',
      col_rec->>'schema_name',
      col_rec->>'table_name',
      col_rec->>'column_name'
    );
  end loop;

  -- Remove old enum WITHOUT CASCADE (fails safely & rolls back if any unexpected dependency exists)
  drop type public.user_role;

  -- Rename replacement enum into place
  alter type public.user_role_2role_tmp rename to user_role;

  -- Restore saved defaults (remapping any 'super_admin' default literal -> 'admin')
  for col_rec in select * from jsonb_array_elements(saved_defaults) loop
    restored_default := regexp_replace(col_rec->>'default_expr', '''super_admin''', '''admin''', 'gi');
    execute format(
      'alter table %I.%I alter column %I set default %s',
      col_rec->>'schema_name',
      col_rec->>'table_name',
      col_rec->>'column_name',
      restored_default
    );
  end loop;
end $$;

-- =============================================================================
-- Step 3: Normalize any text-typed legacy role columns & preserve owner admin
--         (only touches tables/columns verified to exist)
-- =============================================================================
do $$
declare
  profiles_role_type text;
  profiles_has_email boolean;
  audit_actor_role_type text;
begin
  -- Check public.profiles.role and public.profiles.email
  select udt_name
    into profiles_role_type
  from information_schema.columns
  where table_schema = 'public' and table_name = 'profiles' and column_name = 'role';

  select exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'email'
  ) into profiles_has_email;

  if profiles_role_type in ('text', 'varchar', 'bpchar') then
    execute 'update public.profiles set role = ''admin'' where role = ''super_admin''';
  end if;

  if profiles_role_type is not null and profiles_has_email then
    if profiles_role_type = 'user_role' then
      update public.profiles
      set role = 'admin'::public.user_role
      where lower(email) = 'evans@gavalter.store'
        and role is distinct from 'admin'::public.user_role;
    elsif profiles_role_type in ('text', 'varchar', 'bpchar') then
      update public.profiles
      set role = 'admin'
      where lower(email) = 'evans@gavalter.store'
        and role is distinct from 'admin';
    end if;
  else
    raise notice 'Skipped evans@gavalter.store update: public.profiles(email, role) not found.';
  end if;

  -- Also normalize public.audit_log.actor_role ONLY if that table/column exists as text
  select udt_name
    into audit_actor_role_type
  from information_schema.columns
  where table_schema = 'public' and table_name = 'audit_log' and column_name = 'actor_role';

  if audit_actor_role_type in ('text', 'varchar', 'bpchar') then
    execute 'update public.audit_log set actor_role = ''admin'' where actor_role = ''super_admin''';
  end if;
end $$;

-- =============================================================================
-- Step 4: Finalize public.is_admin() using verified public.profiles columns
-- =============================================================================
do $$
declare
  profiles_has_id boolean;
  profiles_role_type text;
begin
  select exists (
    select 1 from information_schema.columns
    where table_schema = 'public' and table_name = 'profiles' and column_name = 'id'
  ) into profiles_has_id;

  select udt_name
    into profiles_role_type
  from information_schema.columns
  where table_schema = 'public' and table_name = 'profiles' and column_name = 'role';

  if profiles_has_id and profiles_role_type = 'user_role' then
    create or replace function public.is_admin()
    returns boolean
    language sql
    stable
    security definer
    set search_path = public
    as $fn$
      select exists (
        select 1 from public.profiles
        where id = auth.uid() and role = 'admin'::public.user_role
      );
    $fn$;
  elsif profiles_has_id and profiles_role_type in ('text', 'varchar', 'bpchar') then
    create or replace function public.is_admin()
    returns boolean
    language sql
    stable
    security definer
    set search_path = public
    as $fn$
      select exists (
        select 1 from public.profiles
        where id = auth.uid() and role = 'admin'
      );
    $fn$;
  else
    raise notice 'Left existing public.is_admin() unchanged: public.profiles(id, role) not found with expected type.';
  end if;
end $$;

-- =============================================================================
-- Step 5: Preserve RLS & ensure admin-only write policy on business_security_policy
--         (leaves every other table's RLS policies untouched)
-- =============================================================================
do $$
begin
  if to_regclass('public.business_security_policy') is not null
     and to_regprocedure('public.is_admin()') is not null then
    alter table public.business_security_policy enable row level security;

    if not exists (
      select 1 from pg_policies
      where schemaname = 'public'
        and tablename = 'business_security_policy'
        and policyname = 'sec_policy_select_team'
    ) then
      create policy "sec_policy_select_team"
        on public.business_security_policy
        for select
        using (auth.uid() is not null);
    end if;

    drop policy if exists "sec_policy_modify_admin" on public.business_security_policy;
    create policy "sec_policy_modify_admin"
      on public.business_security_policy
      for all
      using (public.is_admin())
      with check (public.is_admin());
  else
    raise notice 'Skipped business_security_policy policy recreation: table or public.is_admin() not present.';
  end if;
end $$;

commit;

-- =============================================================================
-- Post-migration verification queries (read-only; run after commit):
-- =============================================================================
-- 1) Confirm public.user_role values are strictly ('admin', 'sales'):
--    select e.enumlabel
--    from pg_enum e
--    join pg_type t on t.oid = e.enumtypid
--    join pg_namespace n on n.oid = t.typnamespace
--    where n.nspname = 'public' and t.typname = 'user_role'
--    order by e.enumsortorder;
--
-- 2) Confirm evans@gavalter.store is 'admin' and list existing profiles:
--    select email, role from public.profiles order by created_at;
--
-- 3) Confirm NO remaining super_admin policies or is_super_admin() function:
--    select schemaname, tablename, policyname from pg_policies
--    where coalesce(qual, '') ~* '(is_super_admin|super_admin)'
--       or coalesce(with_check, '') ~* '(is_super_admin|super_admin)';
--    select n.nspname, p.proname from pg_proc p
--    join pg_namespace n on n.oid = p.pronamespace
--    where p.proname = 'is_super_admin';
--
-- 4) Identify WHICH live table lacked "lead_id" when schema.sql ran:
--    select t.table_name,
--           exists (
--             select 1 from information_schema.columns c
--             where c.table_schema = 'public'
--               and c.table_name = t.table_name
--               and c.column_name = 'lead_id'
--           ) as has_lead_id
--    from (values ('lead_logs'), ('customers'), ('orders')) as t(table_name);
