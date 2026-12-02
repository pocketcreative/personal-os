-- Client skills bundle (2 Dec 2026). Skills are universal now: the
-- Internal / Clients split is gone from the UI, and a "Give to clients" tick
-- (in_client_bundle) decides which skills go into the one bundle download.
-- The bundle is shared with a new share type 'skill_bundle', which like 'cms'
-- shares a whole set, not one row, so its resource_id is null.
-- The `audience` column stays (no longer read by the UI).

alter table skills add column if not exists in_client_bundle boolean not null default false;

alter table shares drop constraint shares_resource_type_check;
alter table shares add constraint shares_resource_type_check
  check (resource_type in ('sop', 'board', 'skill', 'cms', 'skill_bundle'));

alter table shares drop constraint shares_resource_id_required_unless_cms;
alter table shares add constraint shares_resource_id_required_unless_cms
  check (resource_type in ('cms', 'skill_bundle') or resource_id is not null);
alter table shares drop constraint shares_cms_resource_id_null;
alter table shares add constraint shares_cms_resource_id_null
  check (resource_type not in ('cms', 'skill_bundle') or resource_id is null);

-- The skills partners get today.
update skills set in_client_bundle = true
where slug in (
  'topic-ideation', 'ai-short-form-scriptwriting', 'my-ad-copy-buddy', 'static-copy-buddy',
  'static-creative-designer', 'text-reel-copywriter', 'text-reel-storyboard', 'humanizer', 'video-editor-client'
);

-- Down (manual, if ever needed):
--   delete from shares where resource_type = 'skill_bundle';
--   restore the three constraints exactly as in 0037;
--   alter table skills drop column in_client_bundle;
