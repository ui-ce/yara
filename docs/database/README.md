# YARA Database Schema (Supabase / PostgreSQL)

This directory is the **single source of truth** for YARA's relational schema, storage policies, and Row Level Security (RLS) rules.

## Quickstart (Fresh or Existing Supabase Project)

1. Open **Supabase Dashboard → SQL Editor → New query**.
2. Paste and run `schema-full.sql` (all statements are **idempotent** and safe to re-run), **or** run files `01_core_auth_admin.sql` through `07_execution_telemetry.sql` in numeric order.
3. Grant your first administrator account (see **Managing Administrators** below).

## Schema Modules

| File | Objects | Purpose |
| :--- | :--- | :--- |
| `01_core_auth_admin.sql` | `admin_users`, `is_admin()`, `set_updated_at()` | Server-controlled admin RBAC & shared triggers |
| `02_quiz_attempts.sql` | `quiz_attempts` | Immutable student quiz history & per-question JSONB answers |
| `03_test_questions.sql` | `test_questions` | Bilingual question bank (public read for Guest Mode, admin write) |
| `04_algorithm_content.sql` | `algorithm_content`, bucket `algorithm-notes` | Learn/Practice bilingual content & downloadable PDF lecture notes |
| `05_custom_algorithms.sql` | `custom_algorithms` | Community/built-in algorithms with GIN-indexed tags & moderation lifecycle |
| `06_admin_sql_rpc.sql` | `admin_run_sql(text)` | Hardened read-only SQL console RPC (`SECURITY INVOKER`, 5s timeout) |
| `07_execution_telemetry.sql` | `execution_telemetry` | Append-only NL vs. Python runtime telemetry for empirical evaluation |
| `schema-full.sql` | All of the above | Single-paste deployment bundle |

## Security & RLS Matrix

Admin privileges are **never** trusted from `user_metadata` (which end users can mutate via `supabase.auth.updateUser()`). Instead, `public.is_admin()` validates either `app_metadata.is_admin = true` or membership in the write-locked `public.admin_users` table.

| Table / Bucket | `anon` (Guest) | `authenticated` (Student) | `admin` |
| :--- | :--- | :--- | :--- |
| `admin_users` | — | Select own row | Select all (write via SQL/service role only) |
| `quiz_attempts` | — | Select/Insert own (immutable) | Select all (immutable) |
| `test_questions` | Select | Select | Select / Insert / Update / Delete |
| `algorithm_content` | Select | Select | Select / Insert / Update / Delete |
| `storage: algorithm-notes` | Select / Download | Select / Download | Upload / Replace / Delete |
| `custom_algorithms` | Select `approved` | Select `approved`/own; Submit/Edit/Delete own `pending` | Full CRUD + Approve/Reject |
| `execution_telemetry` | Insert (`user_id IS NULL`) | Insert own/anon; Select own | Select all (append-only) |

## Managing Administrators

Run in the Supabase SQL Editor (uses `service_role` privileges):

```sql
-- Grant admin access by email
insert into public.admin_users (user_id, note)
select id, 'Course instructor / project maintainer'
from auth.users
where email = 'instructor@example.com'
on conflict (user_id) do nothing;

-- Revoke admin access
delete from public.admin_users
where user_id = (select id from auth.users where email = 'instructor@example.com');
```

### Migrating Legacy Admins from `user_metadata`

If an existing deployment previously set `user_metadata.is_admin = true`, run this once after applying `schema-full.sql`:

```sql
insert into public.admin_users (user_id, note)
select id, 'Migrated from legacy user_metadata.is_admin'
from auth.users
where coalesce((raw_user_meta_data ->> 'is_admin')::boolean, false) = true
on conflict (user_id) do nothing;
```
