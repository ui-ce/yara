-- ============================================================================
-- YARA — 03: Test Question Bank (Bilingual, Guest-Readable, Admin-Managed)
-- ============================================================================

create table if not exists public.test_questions (
  id uuid primary key default gen_random_uuid(),

  algorithm_id text not null,
  difficulty text not null check (difficulty in ('easy', 'medium', 'hard')),
  set_number integer not null check (set_number > 0),
  language text not null check (language in ('en', 'fa')),
  position integer not null default 0,

  type text not null check (type in ('conceptual', 'execution', 'code')),
  prompt text not null,
  options jsonb not null,
  correct_option_id text not null,
  explanation text not null,

  -- Present when type = 'execution'
  visualization jsonb,
  -- Present when type = 'code'
  code_lines jsonb,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null
);

alter table public.test_questions
  add column if not exists updated_at timestamptz not null default now();

create index if not exists test_questions_lookup_idx
  on public.test_questions (algorithm_id, language, difficulty, set_number, position);

drop trigger if exists trg_test_questions_updated_at on public.test_questions;
create trigger trg_test_questions_updated_at
  before update on public.test_questions
  for each row
  execute function public.set_updated_at();

alter table public.test_questions enable row level security;

-- Public read enables Guest Mode without login.
drop policy if exists "select questions" on public.test_questions;
create policy "select questions"
  on public.test_questions for select
  to anon, authenticated
  using (true);

drop policy if exists "admins insert questions" on public.test_questions;
create policy "admins insert questions"
  on public.test_questions for insert
  to authenticated
  with check (public.is_admin());

drop policy if exists "admins update questions" on public.test_questions;
create policy "admins update questions"
  on public.test_questions for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "admins delete questions" on public.test_questions;
create policy "admins delete questions"
  on public.test_questions for delete
  to authenticated
  using (public.is_admin());
