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
