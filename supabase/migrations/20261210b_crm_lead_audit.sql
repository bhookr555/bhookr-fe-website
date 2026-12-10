-- ==============================================================================
-- BHOOKR CRM - lead audit log
--
-- One row per changed field on a lead: who changed what, from which value to
-- which value, when, and from which CRM page. Written by the server only
-- (service role); the browser never reads or writes this table directly.
--
-- Append-only: a trigger rejects UPDATE and DELETE, so history cannot be edited.
-- Safe to run more than once. Touches no existing table.
-- ==============================================================================

create table if not exists crm_lead_audit (
  id               bigint generated always as identity primary key,
  created_at       timestamptz not null default now(),

  -- the lead
  lead_key         text not null,          -- crm_pipeline key: lead id, email or phone_XXXXXXXXXX
  lead_id          text,                   -- leads.id / meta_leads.id when known
  lead_source      text,                   -- website | meta | unknown
  lead_name        text,
  lead_email       text,
  lead_phone       text,

  -- the change
  action           text not null,          -- update | note_added | reset
  field            text not null,          -- status | plan_type | amount | payment_method | note | meta_notes
  old_value        text,
  new_value        text,

  -- who / where
  changed_by_email text,
  changed_by_role  text,
  page             text,                   -- CRM page the change was made from (from Referer)
  ip               text,
  user_agent       text
);

create index if not exists idx_crm_lead_audit_lead_id  on crm_lead_audit (lead_id, created_at desc);
create index if not exists idx_crm_lead_audit_lead_key on crm_lead_audit (lead_key, created_at desc);
create index if not exists idx_crm_lead_audit_created  on crm_lead_audit (created_at desc);
create index if not exists idx_crm_lead_audit_by       on crm_lead_audit (changed_by_email, created_at desc);

alter table crm_lead_audit enable row level security;   -- no policies: service role only

create or replace function crm_lead_audit_append_only() returns trigger
language plpgsql as $$
begin
  raise exception 'crm_lead_audit is append-only';
end;
$$;

drop trigger if exists crm_lead_audit_no_change on crm_lead_audit;
create trigger crm_lead_audit_no_change
  before update or delete on crm_lead_audit
  for each row execute function crm_lead_audit_append_only();

-- ------------------------------------------------------------------------------
-- System Admin role: full access to every module, and the only role that can
-- open Lead logs (/crm/lead-logs). Built-in, so it can't be deleted in People.
-- ------------------------------------------------------------------------------
insert into crm_roles (key, label, description, permissions, is_system, created_by)
values (
  'system_admin',
  'System Admin',
  'Full access to every module, plus Lead logs (the lead audit trail).',
  '{"dashboard":"write","meta":"write","utm":"write","pricing":"write"}'::jsonb,
  true,
  'migration'
)
on conflict (key) do nothing;
