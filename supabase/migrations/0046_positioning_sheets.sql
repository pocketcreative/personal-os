-- Positioning quiz answers, saved online while a partner types (the quiz page
-- is tools.acquireclients.ai/differentiation-system). One row per partner.
--
-- `fields` is one flat map, a key per question, so two people editing
-- different questions at the same time never overwrite each other: every save
-- merges only the keys it changed.
-- `token` is the partner's private link (same format as share links).
--
-- To apply: paste this file's contents into the Supabase SQL Editor and run
-- it (same convention as prior migrations in this repo).

create table positioning_sheets (
  id uuid primary key default gen_random_uuid(),
  user_id text not null default 'brendan',
  token text not null unique,
  name text not null,
  email text not null,
  fields jsonb not null default '{}'::jsonb,
  fields_backup jsonb,
  rev bigint not null default 0,
  done integer not null default 0,
  total integer not null default 0,
  last_by text not null default 'partner' check (last_by in ('partner', 'brendan')),
  submitted_at timestamptz,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index positioning_sheets_active_email on positioning_sheets (user_id, lower(email)) where archived_at is null;

-- No policy on purpose (same as 0028/0030): only the server's service role key
-- can read or write this table.
alter table positioning_sheets enable row level security;

-- Merges the changed answers in one step. p_reset empties the sheet first and
-- keeps the old answers in fields_backup.
create or replace function positioning_merge(
  p_token text, p_patch jsonb, p_done integer, p_total integer, p_by text, p_submitted_at timestamptz, p_reset boolean
) returns setof positioning_sheets
language sql
as $$
  update positioning_sheets set
    fields_backup = case when p_reset then fields else fields_backup end,
    fields = case when p_reset then p_patch else fields || p_patch end,
    done = p_done, total = p_total, last_by = p_by, submitted_at = p_submitted_at,
    rev = rev + 1, updated_at = now()
  where token = p_token and archived_at is null
  returning *;
$$;

revoke execute on function positioning_merge(text, jsonb, integer, integer, text, timestamptz, boolean) from public, anon, authenticated;
grant execute on function positioning_merge(text, jsonb, integer, integer, text, timestamptz, boolean) to service_role;
