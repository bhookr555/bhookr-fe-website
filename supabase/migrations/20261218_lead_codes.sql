-- ==============================================================================
-- BHOOKR CRM - readable lead codes
--
-- Every lead gets a human-readable code next to its uuid:
--
--     BHK-W-261218-00123
--     │   │ │      └── running number, ONE counter shared by all sources
--     │   │ └──────── date the lead came in (YYMMDD, India time)
--     │   └────────── source: W = website, G = Google Form, M = Meta (FB / IG)
--     └────────────── brand
--
-- The uuid `id` stays the primary key; everything that points at a lead
-- (first_lead_id, pipeline statuses, crm_lead_audit) keeps using it.
--
-- Codes are set by the database on INSERT and can never change afterwards.
-- The counter is shared across `leads` and `meta_leads`, so a code is unique
-- across both tables. Numbers can have gaps (a failed insert still uses one).
--
-- Existing rows are back-filled oldest first, across both tables together.
-- Safe to run more than once. Changes no existing value; only adds a column.
-- The back-fill does not touch updated_at (the CRM sorts leads by it).
-- Runs as one transaction: if anything fails, nothing is changed.
-- ==============================================================================

begin;

create sequence if not exists lead_code_seq;

alter table leads      add column if not exists lead_code text;
alter table meta_leads add column if not exists lead_code text;

create or replace function make_lead_code(src text, at timestamptz)
returns text
language sql
volatile
as $$
  select 'BHK-' || src || '-'
      || to_char(coalesce(at, now()) at time zone 'Asia/Kolkata', 'YYMMDD') || '-'
      || lpad(nextval('lead_code_seq')::text, 5, '0');
$$;

-- ------------------------------------------------------------------------------
-- Back-fill existing rows, oldest first, one shared counter.
-- ------------------------------------------------------------------------------
-- Keep updated_at as it is while back-filling.
alter table leads      disable trigger trg_leads_updated_at;
alter table meta_leads disable trigger meta_leads_updated_at;

do $$
declare
  r record;
begin
  for r in
    select 'leads' as tbl, id,
           case when lead_source = 'client_form' then 'G' else 'W' end as src,
           created_at as at
      from leads
     where lead_code is null
    union all
    select 'meta_leads', id, 'M', coalesce(meta_created_at, created_at)
      from meta_leads
     where lead_code is null
    order by at nulls last, id
  loop
    if r.tbl = 'leads' then
      update leads set lead_code = make_lead_code(r.src, r.at) where id = r.id;
    else
      update meta_leads set lead_code = make_lead_code(r.src, r.at) where id = r.id;
    end if;
  end loop;
end $$;

alter table leads      enable trigger trg_leads_updated_at;
alter table meta_leads enable trigger meta_leads_updated_at;

create unique index if not exists leads_lead_code_unique      on leads (lead_code);
create unique index if not exists meta_leads_lead_code_unique on meta_leads (lead_code);

-- ------------------------------------------------------------------------------
-- New rows get a code automatically; an existing code can never be changed.
-- ------------------------------------------------------------------------------
create or replace function leads_set_lead_code()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'UPDATE' then
    new.lead_code := coalesce(old.lead_code, new.lead_code);
  end if;
  if new.lead_code is null then
    new.lead_code := make_lead_code(
      case when new.lead_source = 'client_form' then 'G' else 'W' end,
      coalesce(new.created_at, now())
    );
  end if;
  return new;
end;
$$;

create or replace function meta_leads_set_lead_code()
returns trigger
language plpgsql
as $$
begin
  if tg_op = 'UPDATE' then
    new.lead_code := coalesce(old.lead_code, new.lead_code);
  end if;
  if new.lead_code is null then
    new.lead_code := make_lead_code('M', coalesce(new.meta_created_at, new.created_at, now()));
  end if;
  return new;
end;
$$;

drop trigger if exists trg_leads_lead_code on leads;
create trigger trg_leads_lead_code
  before insert or update on leads
  for each row
  execute function leads_set_lead_code();

drop trigger if exists trg_meta_leads_lead_code on meta_leads;
create trigger trg_meta_leads_lead_code
  before insert or update on meta_leads
  for each row
  execute function meta_leads_set_lead_code();

commit;
