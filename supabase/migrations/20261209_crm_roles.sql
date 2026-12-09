-- ==============================================================================
-- BHOOKR CRM - Roles & permissions (People management)
--
-- crm_roles: one row per staff role (admin, sales_admin, marketing_admin, …).
--   permissions = { "<module>": "none" | "read" | "write" } for every CRM
--   sidebar module. "read" = View, "write" = View & update.
-- crm_users.role holds a crm_roles.key.
--
-- Managed in the CRM "People" module, which only the super admin can open.
-- Safe to run more than once. Existing crm_users rows are not changed.
-- ==============================================================================

create table if not exists crm_roles (
  key          text primary key,                    -- slug, e.g. 'sales_admin'
  label        text not null,                       -- e.g. 'Sales Admin'
  description  text,
  permissions  jsonb not null default '{}'::jsonb,
  is_system    boolean not null default false,      -- system roles can't be deleted
  created_by   text,
  updated_by   text,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint crm_roles_key_format check (key ~ '^[a-z][a-z0-9_]{1,39}$')
);

drop trigger if exists crm_roles_updated_at on crm_roles;
create trigger crm_roles_updated_at
  before update on crm_roles
  for each row execute function update_updated_at_column();

alter table crm_roles enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where tablename = 'crm_roles' and policyname = 'Allow service_role full access on crm_roles'
  ) then
    create policy "Allow service_role full access on crm_roles" on crm_roles
      for all using (auth.role() = 'service_role');
  end if;
end $$;

-- Starting roles. Existing rows are left as they are (admin can edit them).
insert into crm_roles (key, label, description, permissions, is_system) values
  ('admin', 'Admin', 'Full access to every module',
    '{"dashboard":"write","meta":"write","utm":"write","pricing":"write"}', true),
  ('auditor', 'Auditor', 'Can view everything, cannot change anything',
    '{"dashboard":"read","meta":"read","utm":"read","pricing":"read"}', true),
  ('manager', 'Manager', 'Runs the sales team',
    '{"dashboard":"write","meta":"write","utm":"write","pricing":"read"}', true),
  ('telecaller', 'Tele-caller', 'Calls leads and updates their status',
    '{"dashboard":"write","meta":"write","utm":"none","pricing":"none"}', true),
  ('sales_admin', 'Sales Admin', 'Owns the sales pipeline and Meta leads',
    '{"dashboard":"write","meta":"write","utm":"read","pricing":"read"}', false),
  ('marketing_admin', 'Marketing Admin', 'Owns campaigns, UTM links and Meta leads',
    '{"dashboard":"read","meta":"write","utm":"write","pricing":"none"}', false)
on conflict (key) do nothing;

create index if not exists idx_crm_users_role_active on crm_users (role, is_active);
