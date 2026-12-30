create table if not exists public.authenticator_mfa (
  user_id uuid primary key references auth.users(id) on delete cascade,
  secret_ciphertext text,
  pending_secret_ciphertext text,
  enabled boolean not null default false,
  recovery_hashes text[] not null default '{}',
  verified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint authenticator_mfa_secret_when_enabled
    check (not enabled or secret_ciphertext is not null)
);

alter table public.authenticator_mfa enable row level security;
revoke all on public.authenticator_mfa from anon, authenticated;
grant all on public.authenticator_mfa to service_role;

create or replace function public.consume_authenticator_recovery_code(
  p_user_id uuid,
  p_code_hash text
)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  affected integer;
begin
  update public.authenticator_mfa
  set recovery_hashes = array_remove(recovery_hashes, p_code_hash),
      updated_at = now()
  where user_id = p_user_id
    and p_code_hash = any(recovery_hashes);
  get diagnostics affected = row_count;
  return affected = 1;
end;
$$;

revoke all on function public.consume_authenticator_recovery_code(uuid, text) from public, anon, authenticated;
grant execute on function public.consume_authenticator_recovery_code(uuid, text) to service_role;
