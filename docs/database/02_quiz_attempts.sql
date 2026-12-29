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
