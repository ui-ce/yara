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
