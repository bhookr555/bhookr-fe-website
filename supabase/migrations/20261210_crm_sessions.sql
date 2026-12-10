-- ==============================================================================
-- BHOOKR CRM - login sessions (refresh-token rotation)
--
-- One row per signed-in device. The browser holds two httpOnly cookies:
--   crm_access_token   access token  (JWT, 15 min)  - sent with every request
--   crm_refresh_token  refresh token (JWT, 7 days)  - sent only to /api/crm/auth/*
-- Each refresh issues a new refresh token (new jti). Only a SHA-256 hash of
-- the current jti is stored. Presenting an older jti means the token was
-- copied, so the whole session is revoked.
--
-- Safe to run more than once. Touches no existing table.
-- ==============================================================================

create table if not exists crm_sessions (
  id                 uuid primary key default gen_random_uuid(),   -- session id (sid in the tokens)
  email              text not null,
  role               text not null,
  current_jti_hash   text not null,
  previous_jti_hash  text,                                        -- for the brief multi-tab race
  rotated_at         timestamptz,
  created_at         timestamptz not null default now(),
  last_used_at       timestamptz not null default now(),
  expires_at         timestamptz not null,                        -- absolute end (30 days)
  revoked_at         timestamptz,
  revoked_reason     text,                                        -- logout | reuse_detected | deactivated | password_reset | removed
  user_agent         text,
  ip                 text
);

create index if not exists idx_crm_sessions_email on crm_sessions (email) where revoked_at is null;
create index if not exists idx_crm_sessions_expires on crm_sessions (expires_at);

alter table crm_sessions enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where tablename = 'crm_sessions' and policyname = 'Allow service_role full access on crm_sessions'
  ) then
    create policy "Allow service_role full access on crm_sessions" on crm_sessions
      for all using (auth.role() = 'service_role');
  end if;
end $$;
