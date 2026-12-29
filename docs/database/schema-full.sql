-- ============================================================================
-- YARA — Full Reproducible Supabase Schema (Single-Run, Idempotent)
-- ============================================================================
-- Generated from docs/database/01_core_auth_admin.sql .. 07_execution_telemetry.sql
-- Safe to run once on a fresh Supabase project or re-run on an existing one.
-- ============================================================================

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


-- ============================================================================
-- YARA — 02: Quiz Attempts (Immutable Student Progress & Assessment History)
-- ============================================================================

create table if not exists public.quiz_attempts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,

  algorithm_id text not null,
  difficulty text not null check (difficulty in ('easy', 'medium', 'hard')),
  question_set_id integer not null check (question_set_id > 0),

  total_questions integer not null check (total_questions > 0),
  correct_count integer not null check (correct_count >= 0 and correct_count <= total_questions),
  score_percent numeric(5, 2) not null check (score_percent >= 0 and score_percent <= 100),
  passed boolean not null,

  -- Array of { questionId, selectedAnswer, correctAnswer, isCorrect }
  answers jsonb not null default '[]'::jsonb,

  attempted_at timestamptz not null default now()
);

create index if not exists quiz_attempts_user_id_idx
  on public.quiz_attempts (user_id);

create index if not exists quiz_attempts_algorithm_idx
  on public.quiz_attempts (algorithm_id, difficulty);

create index if not exists quiz_attempts_attempted_at_idx
  on public.quiz_attempts (attempted_at desc);

alter table public.quiz_attempts enable row level security;

-- Students read only their own attempts; admins/instructors can read all
-- attempts for classroom evaluation and /admin analytics.
drop policy if exists "select own attempts" on public.quiz_attempts;
drop policy if exists "select own or admin attempts" on public.quiz_attempts;
create policy "select own or admin attempts"
  on public.quiz_attempts for select
  to authenticated
  using (auth.uid() = user_id or public.is_admin());

drop policy if exists "insert own attempts" on public.quiz_attempts;
create policy "insert own attempts"
  on public.quiz_attempts for insert
  to authenticated
  with check (auth.uid() = user_id);

-- Deliberately NO update/delete policies: quiz attempts form an immutable
-- academic and progress history.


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


-- ============================================================================
-- YARA — 04: Algorithm Educational Content & Lecture Notes PDF Storage
-- ============================================================================

create table if not exists public.algorithm_content (
  id uuid primary key default gen_random_uuid(),

  algorithm_id text not null,
  language text not null check (language in ('en', 'fa')),

  overview text not null,
  intuition text not null,
  how_it_works jsonb not null default '[]'::jsonb,
  key_characteristic text not null,
  overview_faq jsonb not null default '[]'::jsonb,
  complexity jsonb not null,

  pros jsonb not null default '[]'::jsonb,
  cons jsonb not null default '[]'::jsonb,
  when_to_use jsonb not null default '[]'::jsonb,
  when_not_to_use jsonb not null default '[]'::jsonb,
  applications jsonb not null default '[]'::jsonb,
  implementations jsonb not null default '[]'::jsonb,

  notes_pdf_url text,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references auth.users (id) on delete set null,

  unique (algorithm_id, language)
);

alter table public.algorithm_content
  add column if not exists notes_pdf_url text;

create index if not exists algorithm_content_lookup_idx
  on public.algorithm_content (algorithm_id, language);

drop trigger if exists trg_algorithm_content_updated_at on public.algorithm_content;
create trigger trg_algorithm_content_updated_at
  before update on public.algorithm_content
  for each row
  execute function public.set_updated_at();

alter table public.algorithm_content enable row level security;

drop policy if exists "select algorithm content" on public.algorithm_content;
create policy "select algorithm content"
  on public.algorithm_content for select
  to anon, authenticated
  using (true);

drop policy if exists "admins insert algorithm content" on public.algorithm_content;
create policy "admins insert algorithm content"
  on public.algorithm_content for insert
  to authenticated
  with check (public.is_admin());

drop policy if exists "admins update algorithm content" on public.algorithm_content;
create policy "admins update algorithm content"
  on public.algorithm_content for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "admins delete algorithm content" on public.algorithm_content;
create policy "admins delete algorithm content"
  on public.algorithm_content for delete
  to authenticated
  using (public.is_admin());

-- Storage bucket for downloadable PDF lecture notes (جزوه)
insert into storage.buckets (id, name, public)
values ('algorithm-notes', 'algorithm-notes', true)
on conflict (id) do nothing;

drop policy if exists "public read of algorithm notes" on storage.objects;
create policy "public read of algorithm notes"
  on storage.objects for select
  to anon, authenticated
  using (bucket_id = 'algorithm-notes');

drop policy if exists "admins upload algorithm notes" on storage.objects;
create policy "admins upload algorithm notes"
  on storage.objects for insert
  to authenticated
  with check (bucket_id = 'algorithm-notes' and public.is_admin());

drop policy if exists "admins update algorithm notes" on storage.objects;
create policy "admins update algorithm notes"
  on storage.objects for update
  to authenticated
  using (bucket_id = 'algorithm-notes' and public.is_admin())
  with check (bucket_id = 'algorithm-notes' and public.is_admin());

drop policy if exists "admins delete algorithm notes" on storage.objects;
create policy "admins delete algorithm notes"
  on storage.objects for delete
  to authenticated
  using (bucket_id = 'algorithm-notes' and public.is_admin());


-- ============================================================================
-- YARA — 05: Custom & Community Algorithms Catalog (GIN Tags + Moderation)
-- ============================================================================

create table if not exists public.custom_algorithms (
  id uuid primary key default gen_random_uuid(),

  slug text unique,

  title_en text not null check (char_length(trim(title_en)) between 2 and 120),
  title_fa text not null check (char_length(trim(title_fa)) between 2 and 120),
  description_en text not null default '',
  description_fa text not null default '',

  engine_mode text not null check (engine_mode in ('nl', 'python')),
  visualization_kind text not null check (visualization_kind in ('chart', 'graph', 'stack', 'array2d')),
  source_code text not null check (char_length(trim(source_code)) between 1 and 16000),

  tags text[] not null default '{}'::text[],
  difficulty text not null default 'beginner' check (difficulty in ('beginner', 'intermediate', 'advanced')),

  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  is_builtin boolean not null default false,

  submitted_by uuid references auth.users (id) on delete set null,
  author_name text not null default '',
  reviewed_by uuid references auth.users (id) on delete set null,
  reviewed_at timestamptz,
  review_note text,

  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists custom_algorithms_status_engine_idx
  on public.custom_algorithms (status, engine_mode, created_at desc);

create index if not exists custom_algorithms_tags_gin_idx
  on public.custom_algorithms using gin (tags);

create index if not exists custom_algorithms_submitted_by_idx
  on public.custom_algorithms (submitted_by);

drop trigger if exists trg_custom_algorithms_updated_at on public.custom_algorithms;
create trigger trg_custom_algorithms_updated_at
  before update on public.custom_algorithms
  for each row
  execute function public.set_updated_at();

drop function if exists public.set_custom_algorithms_updated_at();

alter table public.custom_algorithms enable row level security;

drop policy if exists "read approved or own or admin algorithms" on public.custom_algorithms;
create policy "read approved or own or admin algorithms"
  on public.custom_algorithms for select
  to anon, authenticated
  using (
    status = 'approved'
    or auth.uid() = submitted_by
    or public.is_admin()
  );

drop policy if exists "submit pending algorithm or admin insert" on public.custom_algorithms;
create policy "submit pending algorithm or admin insert"
  on public.custom_algorithms for insert
  to authenticated
  with check (
    public.is_admin()
    or (
      auth.uid() is not null
      and auth.uid() = submitted_by
      and status = 'pending'
      and is_builtin = false
      and reviewed_by is null
      and reviewed_at is null
    )
  );

drop policy if exists "update own pending or admin update" on public.custom_algorithms;
create policy "update own pending or admin update"
  on public.custom_algorithms for update
  to authenticated
  using (
    public.is_admin()
    or (auth.uid() = submitted_by and status = 'pending' and is_builtin = false)
  )
  with check (
    public.is_admin()
    or (auth.uid() = submitted_by and status = 'pending' and is_builtin = false)
  );

drop policy if exists "delete own pending or admin delete" on public.custom_algorithms;
create policy "delete own pending or admin delete"
  on public.custom_algorithms for delete
  to authenticated
  using (
    public.is_admin()
    or (auth.uid() = submitted_by and status = 'pending' and is_builtin = false)
  );


-- ============================================================================
-- YARA — 06: Hardened Read-Only Admin SQL Console RPC
-- ============================================================================
-- Safety guarantees (enforced in Postgres, independent of Angular UI):
--   1. Explicit public.is_admin() authorization check.
--   2. SECURITY INVOKER — runs strictly with the caller's own RLS policies.
--   3. Strips trailing semicolons cleanly and rejects inline semicolons.
--   4. Allows only read-only SELECT / WITH queries and blocks data-modifying
--      CTEs and DDL keywords (using PostgreSQL POSIX word boundaries \m/\M).
--   5. Enforces a 5-second local statement_timeout per execution.
-- ============================================================================

create or replace function public.admin_run_sql(query text)
returns setof json
language plpgsql
security invoker
set search_path = public
as $$
declare
  cleaned text;
  normalized text;
begin
  if not public.is_admin() then
    raise exception 'Admins only.';
  end if;

  if query is null or btrim(query) = '' then
    raise exception 'Query cannot be empty.';
  end if;

  perform set_config('statement_timeout', '5000', true);

  cleaned := regexp_replace(btrim(query), ';+\s*$', '');

  normalized := regexp_replace(cleaned, '--[^\n]*', '', 'g');
  normalized := regexp_replace(normalized, '/\*[\s\S]*?\*/', '', 'g');
  normalized := lower(btrim(normalized));

  if position(';' in normalized) > 0 then
    raise exception 'Multiple statements or inline semicolons are not allowed.';
  end if;

  if normalized !~ '^(select|with)\M' then
    raise exception 'Only read-only SELECT or WITH statements are allowed.';
  end if;

  if normalized ~ '\m(insert|update|delete|merge|drop|alter|truncate|create|grant|revoke|copy|call|do)\M' then
    raise exception 'Write or DDL keywords are not allowed in the read-only SQL console.';
  end if;

  return query execute format('select to_json(t) from (%s) as t', cleaned);
end;
$$;

revoke all on function public.admin_run_sql(text) from public;
grant execute on function public.admin_run_sql(text) to authenticated;


-- ============================================================================
-- YARA — 07: Execution Telemetry (Empirical Research & Authoring Analytics)
-- ============================================================================
-- Captures lightweight, anonymized execution metadata across nl-engine and
-- Pyodide (success vs. syntax/runtime errors, step counts, execution latency)
-- to support classroom evaluation studies (RQ2: authoring accessibility).
-- ============================================================================

create table if not exists public.execution_telemetry (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users (id) on delete set null,
  session_id text not null check (char_length(trim(session_id)) between 4 and 128),

  engine_mode text not null check (engine_mode in ('nl', 'python')),
  algorithm_id text,

  event_type text not null check (event_type in ('run_success', 'compile_error', 'runtime_error', 'timeout')),
  error_kind text,
  error_line integer check (error_line is null or error_line > 0),

  step_count integer check (step_count is null or step_count >= 0),
  duration_ms numeric(10, 3) check (duration_ms is null or duration_ms >= 0),
  code_line_count integer check (code_line_count is null or code_line_count >= 0),
  language text not null default 'en' check (language in ('en', 'fa')),

  created_at timestamptz not null default now()
);

create index if not exists execution_telemetry_engine_event_idx
  on public.execution_telemetry (engine_mode, event_type, created_at desc);

create index if not exists execution_telemetry_user_idx
  on public.execution_telemetry (user_id, created_at desc);

create index if not exists execution_telemetry_session_idx
  on public.execution_telemetry (session_id);

alter table public.execution_telemetry enable row level security;

-- Guests can insert with user_id IS NULL; authenticated users can insert with
-- either NULL or their own user_id (preventing cross-user spoofing).
drop policy if exists "insert own or guest telemetry" on public.execution_telemetry;
create policy "insert own or guest telemetry"
  on public.execution_telemetry for insert
  to anon, authenticated
  with check (user_id is null or auth.uid() = user_id);

-- Users may read their own events; admins/researchers can read all events.
drop policy if exists "select own or admin telemetry" on public.execution_telemetry;
create policy "select own or admin telemetry"
  on public.execution_telemetry for select
  to authenticated
  using (auth.uid() = user_id or public.is_admin());

-- Deliberately NO update/delete policies: telemetry logs are append-only.
