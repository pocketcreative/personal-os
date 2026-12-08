-- Systems map (8 Dec 2026): every stage of a customer journey and every
-- system behind it (GHL workflow, human SOP, portal, payment link), with a
-- direct link to fix it. Editable from /systems. Soft delete via status,
-- same convention as links (0032). Seeded with the AC Licensing journey from
-- the 8 Dec read-only GHL inventory (vault: 02. Projects/Personal-OS/systems-map).

create table system_stages (
  id uuid primary key default gen_random_uuid(),
  user_id text not null default 'brendan',
  name text not null,
  dept text not null default 'Ops' check (dept in ('Marketing', 'Sales', 'Ops')),
  description text,
  sort_order integer not null default 0,
  status text not null default 'active' check (status in ('active', 'archived')),
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

create table system_items (
  id uuid primary key default gen_random_uuid(),
  user_id text not null default 'brendan',
  stage_id uuid not null references system_stages(id) on delete cascade,
  name text not null,
  kind text not null default 'Auto' check (kind in ('Auto', 'Human', 'Portal', 'Link', 'Reference')),
  state text not null default 'Active' check (state in ('Active', 'In progress', 'Archived')),
  url text,
  url_label text,
  note text,
  issue text,
  sort_order integer not null default 0,
  status text not null default 'active' check (status in ('active', 'archived')),
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

alter table system_stages enable row level security;
alter table system_items enable row level security;
create index system_stages_user_idx on system_stages (user_id, status, sort_order);
create index system_items_stage_idx on system_items (stage_id, status, sort_order);

-- Seed: AC Licensing journey.
with st as (insert into system_stages (name, dept, description, sort_order) values ('Lead (Growth Roadmap)', 'Marketing', 'Lead fills the quiz, gets their Growth Roadmap, then texts until they reply or book.', 0) returning id)
insert into system_items (stage_id, name, kind, state, url, url_label, note, issue, sort_order) values
  ((select id from st), 'Send Lead Magnet (Growth Roadmap)', 'Auto', 'Active', 'https://app.gohighlevel.com/v2/location/3WWzf2uzvjP26GpU2roX/automation/workflow/ac082060-be85-40af-bb04-3e0622b83b8b', 'Open in GHL', 'Quiz webhook. Creates contact, sheet row, opportunity. Over $100k: up to 10 texts, 3h apart.', null, 0),
  ((select id from st), 'Nurture Sequence (Growth Roadmap)', 'Auto', 'Active', 'https://app.gohighlevel.com/v2/location/3WWzf2uzvjP26GpU2roX/automation/workflow/1831900f-cc8a-44dc-b77b-a04ac4af7fcd', 'Open in GHL', 'Started by Send Lead Magnet if they never reply. SMS + email to book a call.', null, 1),
  ((select id from st), 'AI Setter (Growth Roadmap)', 'Auto', 'Active', 'https://app.gohighlevel.com/v2/location/3WWzf2uzvjP26GpU2roX/automation/workflow/ef81083e-74bc-4863-8b3f-5c77d05b8e36', 'Open in GHL', 'Lead replies to roadmap or nurture texts, over $100k: AI setter tag on.', null, 2),
  ((select id from st), 'Remove AI Setter', 'Auto', 'Active', 'https://app.gohighlevel.com/v2/location/3WWzf2uzvjP26GpU2roX/automation/workflow/48f68384-872f-43a8-bef7-3e94b509722d', 'Open in GHL', 'Form ''Remove AI Conversation'' removes the AI tag.', null, 3);

with st as (insert into system_stages (name, dept, description, sort_order) values ('Pre-Frame', 'Sales', 'Lead booked Advisory Call (Licensing). Warm them up and make sure they show.', 1) returning id)
insert into system_items (stage_id, name, kind, state, url, url_label, note, issue, sort_order) values
  ((select id from st), 'Reminder Sequence (Advisory Call)', 'Auto', 'Active', 'https://app.gohighlevel.com/v2/location/3WWzf2uzvjP26GpU2roX/automation/workflow/de68f79d-9bd5-434b-8648-868ff623b5b8', 'Open in GHL', 'Fires on Advisory Call (Licensing) bookings.', null, 0),
  ((select id from st), 'Value Sequence (Advisory Call)', 'Auto', 'Active', 'https://app.gohighlevel.com/v2/location/3WWzf2uzvjP26GpU2roX/automation/workflow/24d69060-7748-4ea0-a5fa-045bc914ed24', 'Open in GHL', null, 'Not reached by Licensing bookings. Only started from the Partnership calendar flow.', 1),
  ((select id from st), 'Booking Confirmation (Advisory Call)', 'Auto', 'Active', 'https://app.gohighlevel.com/v2/location/3WWzf2uzvjP26GpU2roX/automation/workflow/4c0922b2-df9f-4ca1-b839-020b2d3448f8', 'Open in GHL', null, 'Triggers only on Advisory Call (Partnership Offer), not Licensing. Also adds the ''call booked'' tag.', 2),
  ((select id from st), 'Lead Replied Alert', 'Auto', 'Active', 'https://app.gohighlevel.com/v2/location/3WWzf2uzvjP26GpU2roX/automation/workflow/02b55a33-728b-4889-9ce7-39a89c827daa', 'Open in GHL', null, 'Needs tag ''pc leads: call booked'', which Licensing bookings never get.', 3);

with st as (insert into system_stages (name, dept, description, sort_order) values ('Advisory Call (Licensing)', 'Sales', 'The sales call. Close or follow up.', 2) returning id)
insert into system_items (stage_id, name, kind, state, url, url_label, note, issue, sort_order) values
  ((select id from st), 'Sales script', 'Human', 'Active', null, 'Vault', 'Sales script Doc (Licensing rows).', null, 0),
  ((select id from st), 'No-Show Follow Up', 'Auto', 'Active', 'https://app.gohighlevel.com/v2/location/3WWzf2uzvjP26GpU2roX/automation/workflow/2b5757f4-4795-42cb-92dc-39da5e370598', 'Open in GHL', null, 'Fires on tag ''pc leads: no show''. Not checked who adds that tag for Licensing calls.', 1),
  ((select id from st), 'Call outcome tracking', 'Auto', 'Active', 'https://app.gohighlevel.com/v2/location/3WWzf2uzvjP26GpU2roX/automation/workflow/d22514be-2bb0-4cf0-8506-d27d7530801d', 'Open in GHL', null, 'Runs on the old Authority Agent Program pipeline. Not checked if Licensing deals use it.', 2);

with st as (insert into system_stages (name, dept, description, sort_order) values ('Close + Payment', 'Sales', 'Card payment. Creates the Ops card and starts onboarding.', 3) returning id)
insert into system_items (stage_id, name, kind, state, url, url_label, note, issue, sort_order) values
  ((select id from st), 'Payment Link (Licensing, S$9,800)', 'Link', 'Active', 'https://link.fastpaydirect.com/payment-link/6addcb3eef1f4f0eb024ed95', 'Open link', 'GHL payment link ''Acquire Clients Licensing System''. Card only.', null, 0),
  ((select id from st), 'Payment Link (Deposit, S$500)', 'Link', 'Active', 'https://link.fastpaydirect.com/payment-link/6affe4c721a48a3872d27c79', 'Open link', null, 'Not confirmed this deposit link is for Licensing.', 1),
  ((select id from st), 'All Payment Links', 'Link', 'Active', 'https://app.gohighlevel.com/v2/location/3WWzf2uzvjP26GpU2roX/payments/v2/paymentlinks', 'Open in GHL', 'Split pay is charged by hand on the same product.', null, 2),
  ((select id from st), 'Transactions (Stripe)', 'Link', 'Active', 'https://app.gohighlevel.com/v2/location/3WWzf2uzvjP26GpU2roX/payments/v2/transactions', 'Open in GHL', null, null, 3),
  ((select id from st), 'Create Ops Card (Licensing Payment)', 'Auto', 'Active', 'https://app.gohighlevel.com/v2/location/3WWzf2uzvjP26GpU2roX/automation/workflow/dbe33783-4dd2-4868-a2c5-b6e91aca5aeb', 'Open in GHL', 'Card payment creates the Ops card at New client.', null, 4),
  ((select id from st), 'Payment Tracker', 'Auto', 'Active', 'https://app.gohighlevel.com/v2/location/3WWzf2uzvjP26GpU2roX/automation/workflow/8afe7d76-dc03-43d0-b813-d5f790ae60e8', 'Open in GHL', 'Every payment adds a sheet row.', null, 5),
  ((select id from st), 'Payment Failed Alert', 'Auto', 'Active', 'https://app.gohighlevel.com/v2/location/3WWzf2uzvjP26GpU2roX/automation/workflow/e6e59bcc-d37c-4e52-a883-1d997f41b28b', 'Open in GHL', 'Failed payment: sheet row + alert.', null, 6),
  ((select id from st), 'Client Tags (Agreement)', 'Auto', 'Active', 'https://app.gohighlevel.com/v2/location/3WWzf2uzvjP26GpU2roX/automation/workflow/4800c1e4-0b0d-46ab-b30e-e67aa8b4ef38', 'Open in GHL', null, 'Second trigger still points to the old ''Disruptive Social'' document template.', 7);

with st as (insert into system_stages (name, dept, description, sort_order) values ('Onboarding', 'Ops', 'Portal access, welcome email + SMS, skills access, prep course, nudge timer.', 4) returning id)
insert into system_items (stage_id, name, kind, state, url, url_label, note, issue, sort_order) values
  ((select id from st), 'Send Agreement', 'Auto', 'Active', 'https://app.gohighlevel.com/v2/location/3WWzf2uzvjP26GpU2roX/automation/workflow/b727975b-9cb4-4ffc-ad80-1d338588b9cc', 'Open in GHL', 'Form submitted sends the agreement. Verified 3 Dec. Form still named "Agreement Form (Authority agent program)".', null, 0),
  ((select id from st), 'Agreement Form', 'Link', 'Active', 'https://api.leadconnectorhq.com/widget/form/HiYnw9aI0EGB0NEdTHgB', 'Open form', 'Link goes out in the welcome email.', null, 1),
  ((select id from st), 'Onboarding Sequence', 'Auto', 'Active', 'https://app.gohighlevel.com/v2/location/3WWzf2uzvjP26GpU2roX/automation/workflow/01ad8e46-5b7b-44c0-983a-cabb20b4d78a', 'Open in GHL', 'Grants portal + Boardroom Prep, sets prep 0%, starts Prep Nudges.', null, 2),
  ((select id from st), 'Post-sale checklist (WhatsApp group, equipment)', 'Human', 'Active', 'https://docs.google.com/document/d/14oEtqiJqxXcqUk6gW8Hjk1oEjlm1B7zYB8PmkfJ4YWk/edit', 'Runbook', 'Runbook: Post sale.', null, 3);

with st as (insert into system_stages (name, dept, description, sort_order) values ('Gameplan Call', 'Ops', 'Positioning, goal and ad spend, boardroom date.', 5) returning id)
insert into system_items (stage_id, name, kind, state, url, url_label, note, issue, sort_order) values
  ((select id from st), 'Reminder Sequence (Gameplan Call)', 'Auto', 'Active', 'https://app.gohighlevel.com/v2/location/3WWzf2uzvjP26GpU2roX/automation/workflow/7f01233b-7783-4bb8-a85b-12af8c6292f9', 'Open in GHL', 'Fires on Gameplan Call bookings.', null, 0),
  ((select id from st), 'Gameplan call script', 'Human', 'Active', 'https://docs.google.com/document/d/14oEtqiJqxXcqUk6gW8Hjk1oEjlm1B7zYB8PmkfJ4YWk/edit', 'Runbook', 'Runbook: Gameplan call.', null, 1);

with st as (insert into system_stages (name, dept, description, sort_order) values ('Boardroom Prep', 'Ops', '8 prep lessons. Without the prep, we can''t install the system.', 6) returning id)
insert into system_items (stage_id, name, kind, state, url, url_label, note, issue, sort_order) values
  ((select id from st), 'Prep Tracker (Boardroom)', 'Auto', 'Active', 'https://app.gohighlevel.com/v2/location/3WWzf2uzvjP26GpU2roX/automation/workflow/915c9a9c-5f51-41ac-939f-2da988a9a122', 'Open in GHL', 'Tested 7 Dec, incl. a real portal tick.', null, 0),
  ((select id from st), 'Prep Nudges (Boardroom)', 'Auto', 'Active', 'https://app.gohighlevel.com/v2/location/3WWzf2uzvjP26GpU2roX/automation/workflow/76380b2e-1c3b-42d0-a1b9-0787dcb8414b', 'Open in GHL', 'Day 3, 6, 9 with no lesson ticked.', null, 1),
  ((select id from st), 'Boardroom Prep course', 'Portal', 'Active', 'https://courses.pocketcreative.sg/login', 'Portal', null, null, 2),
  ((select id from st), 'Call partner if prep not done', 'Human', 'Active', 'https://docs.google.com/document/d/14oEtqiJqxXcqUk6gW8Hjk1oEjlm1B7zYB8PmkfJ4YWk/edit', 'Runbook', 'After the 1-day alert.', null, 3),
  ((select id from st), 'Message copy', 'Reference', 'Active', null, 'Vault', 'Licensing/boardroom-prep-messages.md', null, 4);

with st as (insert into system_stages (name, dept, description, sort_order) values ('Boardroom', 'Ops', '2 full days installing the system.', 7) returning id)
insert into system_items (stage_id, name, kind, state, url, url_label, note, issue, sort_order) values
  ((select id from st), 'Reminder Sequence (Boardroom)', 'Auto', 'Active', 'https://app.gohighlevel.com/v2/location/3WWzf2uzvjP26GpU2roX/automation/workflow/09bb598d-1131-40df-9950-5639e95a9d07', 'Open in GHL', 'Daily prep countdown from 7 days out. Tested 7 Dec.', null, 0),
  ((select id from st), 'S$895 Continuation Billing', 'Auto', 'Active', 'https://app.gohighlevel.com/v2/location/3WWzf2uzvjP26GpU2roX/payments/invoices', 'Recurring invoices', 'Started by the boardroom booking. Moves with the date. Tested 7 Dec.', null, 1),
  ((select id from st), 'Boardroom day checklist (Jarrett, room, gift)', 'Human', 'Active', 'https://docs.google.com/document/d/14oEtqiJqxXcqUk6gW8Hjk1oEjlm1B7zYB8PmkfJ4YWk/edit', 'Runbook', null, null, 2);

with st as (insert into system_stages (name, dept, description, sort_order) values ('Advisory (4 months)', 'Ops', 'Biweekly group call, monthly 1:1, AI and SOP updates.', 8) returning id)
insert into system_items (stage_id, name, kind, state, url, url_label, note, issue, sort_order) values
  ((select id from st), 'Reminder Sequence (Advisory Call)', 'Auto', 'Active', 'https://app.gohighlevel.com/v2/location/3WWzf2uzvjP26GpU2roX/automation/workflow/de68f79d-9bd5-434b-8648-868ff623b5b8', 'Open in GHL', 'Same calendar as the sales call.', null, 0),
  ((select id from st), 'Group Call calendar + reminders', 'Auto', 'In progress', null, null, null, 'No GHL calendar yet.', 1),
  ((select id from st), 'Monthly 1:1 calendar', 'Auto', 'In progress', null, null, null, 'Not confirmed which calendar this uses.', 2);

with st as (insert into system_stages (name, dept, description, sort_order) values ('Continuation / Exit', 'Ops', 'S$895 a month after 4 months, or exit.', 9) returning id)
insert into system_items (stage_id, name, kind, state, url, url_label, note, issue, sort_order) values
  ((select id from st), 'Remove Skills Access', 'Auto', 'Active', 'https://app.gohighlevel.com/v2/location/3WWzf2uzvjP26GpU2roX/automation/workflow/e73ba8aa-5bcc-4862-ac79-c5ed059c89b6', 'Open in GHL', 'Ops card to Refunded / No continuation.', null, 0),
  ((select id from st), 'Cancel S$895 Billing', 'Auto', 'Active', 'https://app.gohighlevel.com/v2/location/3WWzf2uzvjP26GpU2roX/payments/invoices', 'Recurring invoices', 'Same trigger, cancels the schedule. Tested 7 Dec.', null, 1);

-- Down (manual): drop table system_items; drop table system_stages;
