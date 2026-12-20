-- ==============================================================================
-- BHOOKR CRM - followup reminders
--
-- crm_followups       one row per reminder: which lead, which day (and time),
--                     who created it, and whether it is still open.
-- crm_followup_audit  append-only history: created, rescheduled (old day -> new
--                     day), completed, cancelled; who, when and why.
--
-- A person has at most one open reminder per lead. Marking the same lead again
-- moves their reminder; another person marking it gets their own.
--
-- The audit rows are written by a trigger in the same transaction as the
-- change, so a change can never be saved without its history.
--
-- Server only (service role). Safe to run more than once. Touches no existing table.
-- ==============================================================================

begin;

create table if not exists crm_followups (
  id               uuid primary key default gen_random_uuid(),

  -- the lead (copied, so the list needs no joins across leads / meta_leads)
  lead_key         text not null,          -- lead id, or email / phone_XXXXXXXXXX for leads without one
  lead_id          text,
  lead_code        text,
  lead_name        text,
  lead_email       text,
  lead_phone       text,                   -- last 10 digits
  lead_source      text,                   -- website | meta | unknown

  -- the reminder (India dates)
  due_date         date not null,
  due_time         time,                   -- optional
  note             text,
  status           text not null default 'open' check (status in ('open', 'done', 'cancelled')),

  -- who
  created_by_email text not null default '',
  created_by_name  text,
  created_by_role  text,
  created_at       timestamptz not null default now(),

  -- last change: set by the server on every write, copied into the audit row
  updated_by_email text,
  updated_by_role  text,
  updated_at       timestamptz not null default now(),
  change_reason    text,
  closed_at        timestamptz
);

create unique index if not exists crm_followups_one_open
  on crm_followups (lead_key, created_by_email) where status = 'open';
create index if not exists idx_crm_followups_due     on crm_followups (due_date, status);
create index if not exists idx_crm_followups_creator on crm_followups (created_by_email, due_date);
create index if not exists idx_crm_followups_phone   on crm_followups (lead_phone) where status = 'open';

create table if not exists crm_followup_audit (
  id               bigint generated always as identity primary key,
  created_at       timestamptz not null default now(),
  followup_id      uuid not null references crm_followups (id),
  action           text not null,          -- created | rescheduled | note_changed | completed | cancelled | reopened
  old_due_date     date,
  old_due_time     time,
  new_due_date     date,
  new_due_time     time,
  note             text,
  reason           text,
  changed_by_email text,
  changed_by_role  text
);

create index if not exists idx_crm_followup_audit_followup on crm_followup_audit (followup_id, id);

alter table crm_followups      enable row level security;   -- no policies: service role only
alter table crm_followup_audit enable row level security;

-- ------------------------------------------------------------------------------
-- History
-- ------------------------------------------------------------------------------
create or replace function crm_followups_write_audit() returns trigger
language plpgsql as $$
declare
  act text;
begin
  if tg_op = 'INSERT' then
    insert into crm_followup_audit
      (followup_id, action, new_due_date, new_due_time, note, reason, changed_by_email, changed_by_role)
    values
      (new.id, 'created', new.due_date, new.due_time, new.note, new.change_reason, new.created_by_email, new.created_by_role);
    return null;
  end if;

  if new.status is distinct from old.status then
    act := case new.status when 'done' then 'completed' when 'cancelled' then 'cancelled' else 'reopened' end;
  elsif new.due_date is distinct from old.due_date or new.due_time is distinct from old.due_time then
    act := 'rescheduled';
  elsif new.note is distinct from old.note then
    act := 'note_changed';
  else
    return null;
  end if;

  insert into crm_followup_audit
    (followup_id, action, old_due_date, old_due_time, new_due_date, new_due_time, note, reason, changed_by_email, changed_by_role)
  values
    (new.id, act, old.due_date, old.due_time, new.due_date, new.due_time, new.note, new.change_reason, new.updated_by_email, new.updated_by_role);
  return null;
end;
$$;

drop trigger if exists crm_followups_audit on crm_followups;
create trigger crm_followups_audit
  after insert or update on crm_followups
  for each row execute function crm_followups_write_audit();

create or replace function crm_followup_audit_append_only() returns trigger
language plpgsql as $$
begin
  raise exception 'crm_followup_audit is append-only';
end;
$$;

drop trigger if exists crm_followup_audit_no_change on crm_followup_audit;
create trigger crm_followup_audit_no_change
  before update or delete on crm_followup_audit
  for each row execute function crm_followup_audit_append_only();

commit;
