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
