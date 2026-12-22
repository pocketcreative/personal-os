-- Content Director board. Only adds things: nothing existing is changed or removed.
alter table content_items
  -- The edited video. raw_footage stays the untouched footage, so raw can never be posted by mistake.
  -- (LTS cards keep their finished clip in raw_footage, as before.)
  add column if not exists finished_video text,
  -- One short line: what the agent is doing, or "Edited by you".
  add column if not exists agent_note text,
  -- LTS only: the long video this clip was cut from.
  add column if not exists source_item_id uuid references content_items(id) on delete set null;

-- New type "other", and "not started" for every type (Post Production + not started = Ready to edit).
alter table content_items drop constraint if exists content_items_type_check;
alter table content_items add constraint content_items_type_check
  check (type in ('lf', 'lts', 'sf', 'ad', 'vsl', 'other'));
alter table content_items drop constraint if exists content_items_stage_per_type;
alter table content_items add constraint content_items_stage_per_type check (
  (type = 'lf' and stage in ('Draft', 'Pre-Production', 'Production', 'Post Production', 'Scheduled', 'Broadcast', 'LTS', 'Completed'))
  or (type = 'lts' and stage in ('Draft Clips', 'Selected Clips', 'Post Production', 'Scheduled'))
  or (type in ('sf', 'ad', 'vsl', 'other') and stage in ('Draft', 'Pre-Production', 'Production', 'Post Production', 'Scheduled'))
);
alter table content_items drop constraint if exists content_items_status_per_type;
alter table content_items add constraint content_items_status_per_type check (
  status is null or status in ('not started', 'In Progress', 'To Review', 'Complete', 'Archive')
);
