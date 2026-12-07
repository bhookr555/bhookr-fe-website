-- ==============================================================================
-- BHOOKR - Meta (Facebook / Instagram) Lead Ads
--
-- Meta leads live ONLY in this table. They are not written to `leads`, so the
-- Sales Dashboard, pipeline, UTM counts and reports are unaffected. The CRM
-- shows them in their own "Meta Leads" section.
--
-- One row per Meta submission, keyed by Meta's leadgen_id, which makes intake
-- idempotent (Meta retries webhooks; the daily cron back-fills).
--
--   sync_*  columns: fetching the answers from Meta (webhook / cron retries)
--   crm_*   columns: the sales team working the lead (status, notes)
--
-- Safe to run more than once. Does not touch any existing table or row.
-- ==============================================================================

create table if not exists meta_leads (
  id                uuid primary key default gen_random_uuid(),
  leadgen_id        text not null,                    -- Meta lead ID (unique per submission)

  -- Where it came from
  page_id           text,
  form_id           text,
  form_name         text,
  ad_id             text,
  ad_name           text,
  adset_id          text,
  adset_name        text,
  campaign_id       text,
  campaign_name     text,
  platform          text,                             -- 'facebook' | 'instagram'
  is_organic        boolean,
  meta_created_at   timestamptz,                      -- when the person submitted on Meta

  -- Clean UTM view of the above (lowercase slugs), for reporting and filters
  utm_source        text,                             -- 'facebook' | 'instagram'
  utm_medium        text,                             -- 'paid_social' | 'organic'
  utm_campaign      text,                             -- campaign name slug
  utm_term          text,                             -- ad set name slug
  utm_content       text,                             -- ad name slug

  -- Answers: raw exactly as Meta returned them + the fields we recognise
  field_data        jsonb,
  name              text,
  phone             text,                             -- 10 digits, +91 stripped
  email             text,
  city              text,
  state             text,
  pin_code          text,
  address           text,
  age               int,
  gender            text,
  goal              text,
  diet              text,
  food_preference   text,
  plan              text,
  subscription_type text,

  -- Sales team
  crm_status        text not null default 'new',      -- see src/lib/crm/meta-leads.ts
  crm_notes         text,
  crm_updated_by    text,
  crm_updated_at    timestamptz,

  -- Intake bookkeeping
  sync_status       text not null default 'received', -- 'received' | 'processing' | 'processed' | 'failed'
  sync_attempts     int not null default 0,
  sync_error        text,
  received_via      text not null default 'webhook',  -- 'webhook' | 'backfill'
  processed_at      timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

create unique index if not exists meta_leads_leadgen_unique on meta_leads (leadgen_id);
create index if not exists idx_meta_leads_sync on meta_leads (sync_status, created_at);
create index if not exists idx_meta_leads_submitted on meta_leads (meta_created_at desc);
create index if not exists idx_meta_leads_crm_status on meta_leads (crm_status);
create index if not exists idx_meta_leads_form on meta_leads (form_id);
create index if not exists idx_meta_leads_phone on meta_leads (phone);
create index if not exists idx_meta_leads_utm on meta_leads (utm_source, utm_campaign);

drop trigger if exists meta_leads_updated_at on meta_leads;
create trigger meta_leads_updated_at
  before update on meta_leads
  for each row execute function update_updated_at_column();

alter table meta_leads enable row level security;

do $$
begin
  if not exists (
    select 1 from pg_policies
    where tablename = 'meta_leads'
      and policyname = 'Allow service_role full access on meta_leads'
  ) then
    create policy "Allow service_role full access on meta_leads" on meta_leads
      for all using (auth.role() = 'service_role');
  end if;
end $$;
