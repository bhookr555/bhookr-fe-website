-- ==============================================================================
-- BHOOKR CRM - leads added by hand in the CRM
--
-- A lead added from the CRM's "Add lead" form is a normal row in `leads` with
--   lead_source    = 'manual'
--   manual_channel = how they reached us (walk_in, phone_call, whatsapp, ...)
--   added_by       = email of the CRM user who added it
-- UTM columns stay empty, so UTM reports and the ads filter are unaffected.
--
-- Such leads get lead code letter C (added in CRM), e.g. BHK-C-261218-01779.
-- Website stays W, Google Form G, Meta M.
--
-- Safe to run more than once. Changes no existing row or code.
-- ==============================================================================

alter table leads add column if not exists manual_channel text;
alter table leads add column if not exists added_by       text;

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
      case new.lead_source
        when 'client_form' then 'G'
        when 'manual'      then 'C'
        else 'W'
      end,
      coalesce(new.created_at, now())
    );
  end if;
  return new;
end;
$$;
