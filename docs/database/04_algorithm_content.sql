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
