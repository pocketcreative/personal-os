-- KPI targets for /data (8 Dec 2026). Replaces the Targets tab of the Sales
-- sheet: Brendan edits them on the page. One row per target key.
create table data_targets (
  user_id text not null default 'brendan',
  key text not null,
  value numeric not null,
  updated_at timestamptz default now(),
  primary key (user_id, key)
);
alter table data_targets enable row level security;

-- Seed from the sheet's Targets row (06/2026) plus show-up 70% (was hard-coded).
insert into data_targets (key, value) values
  ('ctr', 1.1), ('cpl', 50), ('bookRate', 30), ('showRate', 70), ('closeRate', 30),
  ('costBooked', 150), ('cpa', 600), ('signedRate', 100), ('prepRate', 100), ('oneToOneRate', 100);
-- Down (manual): drop table data_targets;
