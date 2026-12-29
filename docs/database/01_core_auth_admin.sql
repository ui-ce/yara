-- ============================================================================
-- YARA — 01: Core Extensions, Secure Admin Access & Shared Triggers
-- ============================================================================
-- Security model:
--   Admin status MUST NEVER be read from user_metadata (any signed-in user can
--   overwrite their own user_metadata via supabase.auth.updateUser()).
--   Instead, public.is_admin() checks TWO server-controlled sources:
--     1. JWT app_metadata.is_admin = true (modifiable only via service_role)
--     2. Membership in public.admin_users (write-locked via RLS; managed only
--        through Supabase SQL Editor / service_role).
-- ============================================================================

create extension if not exists "pgcrypto";

create table if not exists public.admin_users (
  user_id uuid primary key references auth.users (id) on delete cascade,
  granted_by uuid references auth.users (id) on delete set null,
  note text not null default '',
  created_at timestamptz not null default now()
);

alter table public.admin_users enable row level security;

-- Core admin predicate used across all RLS policies and RPCs.
-- SECURITY DEFINER lets RLS policies check admin_users cleanly without
-- recursive RLS evaluation, while search_path is pinned to public.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    coalesce((auth.jwt() -> 'app_metadata' ->> 'is_admin')::boolean, false)
    or exists (
      select 1
      from public.admin_users au
      where au.user_id = auth.uid()
    );
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated;

-- Backward-compatible alias for earlier custom_algorithms policies.
create or replace function public.is_algo_admin()
returns boolean
language sql
stable
as $$
  select public.is_admin();
$$;

revoke all on function public.is_algo_admin() from public;
grant execute on function public.is_algo_admin() to anon, authenticated;

-- Signed-in users can check only their own membership; admins can view all.
-- Deliberately NO insert/update/delete policies: admins are managed exclusively
-- via Supabase SQL Editor or service_role.
drop policy if exists "read own admin membership or admin read all" on public.admin_users;
create policy "read own admin membership or admin read all"
  on public.admin_users for select
  to authenticated
  using (auth.uid() = user_id or public.is_admin());

-- Shared trigger helper for tables with an updated_at column.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
