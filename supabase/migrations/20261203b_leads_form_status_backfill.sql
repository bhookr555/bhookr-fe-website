-- ==============================================================================
-- BHOOKR - Backfill for 20261023_leads_step_saving_and_repeats.sql
--
-- Run right after 20261023 (which adds form_status with default 'partial').
-- Leads saved before that migration had no form_status, so every old row would
-- show as 'partial'. Mark the finished ones 'completed' using the same rule as
-- /api/crm/leads/submit: step 8 or later, or reached checkout.
--
-- Only touches rows still at the default; safe to run more than once.
-- ==============================================================================

update leads
set form_status = 'completed'
where coalesce(form_status, 'partial') = 'partial'
  and (coalesce(last_step_completed, 0) >= 8 or coalesce(checkout_visited, false));
