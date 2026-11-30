-- ==============================================================================
-- BHOOKR - Diet price management (CRM → Prices) with audit log
--
-- diet_prices        one row per duration × diet type × food preference.
--                    Same numbers the subscribe page used to have hard-coded
--                    (src/constants/subscription.ts). No row = not available.
-- diet_price_audit   every create / update / delete: who, which fields,
--                    previous value → new value. Never updated or deleted.
--
-- Writes go through crm_save_diet_price / crm_delete_diet_price so the price
-- change and its audit entry are saved in ONE transaction.
--
-- Safe to run more than once. Does not touch any existing table or row.
-- ==============================================================================

create table if not exists diet_prices (
  id               uuid primary key default gen_random_uuid(),
  duration         text not null check (duration in ('monthly', '7_days')),
  diet_type        text not null,
  food_preference  text not null,
  breakfast        integer not null default 0 check (breakfast >= 0),
  lunch            integer not null default 0 check (lunch >= 0),
  dinner           integer not null default 0 check (dinner >= 0),
  three_meal       integer not null default 0 check (three_meal >= 0), -- Elite plan (all 3 meals)
  updated_by       text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint diet_prices_combo_unique unique (duration, diet_type, food_preference)
);

create table if not exists diet_price_audit (
  id               uuid primary key default gen_random_uuid(),
  price_id         uuid,            -- no FK: history must survive a delete
  action           text not null check (action in ('create', 'update', 'delete')),
  duration         text not null,
  diet_type        text not null,
  food_preference  text not null,
  changes          jsonb not null,  -- [{ "field": "lunch", "from": 6199, "to": 6299 }, ...]
  actor_email      text,
  actor_role       text,
  created_at       timestamptz not null default now()
);

create index if not exists idx_diet_price_audit_created_at on diet_price_audit (created_at desc);
create index if not exists idx_diet_price_audit_price_id on diet_price_audit (price_id);

drop trigger if exists diet_prices_updated_at on diet_prices;
create trigger diet_prices_updated_at
  before update on diet_prices
  for each row execute function update_updated_at_column();

-- ── Save (create when p_id is null, otherwise update prices of that row) ─────
create or replace function crm_save_diet_price(
  p_id uuid,
  p_duration text,
  p_diet_type text,
  p_food_preference text,
  p_breakfast integer,
  p_lunch integer,
  p_dinner integer,
  p_three_meal integer,
  p_actor_email text,
  p_actor_role text
) returns jsonb
language plpgsql
set search_path = public
as $$
declare
  old_row diet_prices%rowtype;
  new_row diet_prices%rowtype;
  diff jsonb := '[]'::jsonb;
  actor text := coalesce(nullif(p_actor_email, ''), p_actor_role);
begin
  if p_id is null then
    insert into diet_prices (duration, diet_type, food_preference, breakfast, lunch, dinner, three_meal, updated_by)
    values (p_duration, p_diet_type, p_food_preference, p_breakfast, p_lunch, p_dinner, p_three_meal, actor)
    returning * into new_row;

    diff := jsonb_build_array(
      jsonb_build_object('field', 'breakfast',  'from', null, 'to', new_row.breakfast),
      jsonb_build_object('field', 'lunch',      'from', null, 'to', new_row.lunch),
      jsonb_build_object('field', 'dinner',     'from', null, 'to', new_row.dinner),
      jsonb_build_object('field', 'three_meal', 'from', null, 'to', new_row.three_meal)
    );
    insert into diet_price_audit (price_id, action, duration, diet_type, food_preference, changes, actor_email, actor_role)
    values (new_row.id, 'create', new_row.duration, new_row.diet_type, new_row.food_preference, diff, p_actor_email, p_actor_role);

    return jsonb_build_object('changed', true, 'action', 'create', 'row', to_jsonb(new_row));
  end if;

  select * into old_row from diet_prices where id = p_id for update;
  if not found then
    raise exception 'Price row not found' using errcode = 'P0002';
  end if;

  if old_row.breakfast  is distinct from p_breakfast  then diff := diff || jsonb_build_array(jsonb_build_object('field', 'breakfast',  'from', old_row.breakfast,  'to', p_breakfast));  end if;
  if old_row.lunch      is distinct from p_lunch      then diff := diff || jsonb_build_array(jsonb_build_object('field', 'lunch',      'from', old_row.lunch,      'to', p_lunch));      end if;
  if old_row.dinner     is distinct from p_dinner     then diff := diff || jsonb_build_array(jsonb_build_object('field', 'dinner',     'from', old_row.dinner,     'to', p_dinner));     end if;
  if old_row.three_meal is distinct from p_three_meal then diff := diff || jsonb_build_array(jsonb_build_object('field', 'three_meal', 'from', old_row.three_meal, 'to', p_three_meal)); end if;

  if jsonb_array_length(diff) = 0 then
    return jsonb_build_object('changed', false, 'action', 'update', 'row', to_jsonb(old_row));
  end if;

  update diet_prices
     set breakfast = p_breakfast, lunch = p_lunch, dinner = p_dinner, three_meal = p_three_meal, updated_by = actor
   where id = p_id
  returning * into new_row;

  insert into diet_price_audit (price_id, action, duration, diet_type, food_preference, changes, actor_email, actor_role)
  values (new_row.id, 'update', new_row.duration, new_row.diet_type, new_row.food_preference, diff, p_actor_email, p_actor_role);

  return jsonb_build_object('changed', true, 'action', 'update', 'row', to_jsonb(new_row));
end;
$$;

-- ── Delete (combination becomes "not available" on the subscribe page) ───────
create or replace function crm_delete_diet_price(
  p_id uuid,
  p_actor_email text,
  p_actor_role text
) returns jsonb
language plpgsql
set search_path = public
as $$
declare
  old_row diet_prices%rowtype;
begin
  delete from diet_prices where id = p_id returning * into old_row;
  if not found then
    raise exception 'Price row not found' using errcode = 'P0002';
  end if;

  insert into diet_price_audit (price_id, action, duration, diet_type, food_preference, changes, actor_email, actor_role)
  values (
    old_row.id, 'delete', old_row.duration, old_row.diet_type, old_row.food_preference,
    jsonb_build_array(
      jsonb_build_object('field', 'breakfast',  'from', old_row.breakfast,  'to', null),
      jsonb_build_object('field', 'lunch',      'from', old_row.lunch,      'to', null),
      jsonb_build_object('field', 'dinner',     'from', old_row.dinner,     'to', null),
      jsonb_build_object('field', 'three_meal', 'from', old_row.three_meal, 'to', null)
    ),
    p_actor_email, p_actor_role
  );

  return jsonb_build_object('deleted', true, 'row', to_jsonb(old_row));
end;
$$;

-- Only the server (service role) may call these. The anon key is public.
revoke all on function crm_save_diet_price(uuid, text, text, text, integer, integer, integer, integer, text, text) from public, anon, authenticated;
revoke all on function crm_delete_diet_price(uuid, text, text) from public, anon, authenticated;
grant execute on function crm_save_diet_price(uuid, text, text, text, integer, integer, integer, integer, text, text) to service_role;
grant execute on function crm_delete_diet_price(uuid, text, text) to service_role;

-- ── Access: server only, like every other table ──────────────────────────────
alter table diet_prices enable row level security;
alter table diet_price_audit enable row level security;

do $$
begin
  if not exists (select 1 from pg_policies where tablename = 'diet_prices'
                 and policyname = 'Allow service_role full access on diet_prices') then
    create policy "Allow service_role full access on diet_prices" on diet_prices
      for all using (auth.role() = 'service_role');
  end if;
  if not exists (select 1 from pg_policies where tablename = 'diet_price_audit'
                 and policyname = 'Allow service_role full access on diet_price_audit') then
    create policy "Allow service_role full access on diet_price_audit" on diet_price_audit
      for all using (auth.role() = 'service_role');
  end if;
end $$;

-- ── Seed with today's prices (only on first run, logged as "initial import") ─
do $$
begin
  if not exists (select 1 from diet_prices) then
    perform crm_save_diet_price(null, 'monthly', 'low_carb_high_protein', 'veg', 4899, 6199, 4999, 16997, 'system', 'initial import');
    perform crm_save_diet_price(null, 'monthly', 'low_carb_high_protein', 'non_veg', 4899, 6599, 5499, 16997, 'system', 'initial import');
    perform crm_save_diet_price(null, 'monthly', 'low_carb_high_protein', 'eggtarian', 4899, 5130, 4999, 15028, 'system', 'initial import');
    perform crm_save_diet_price(null, 'monthly', 'low_carb_high_protein', 'vegan', 4899, 5469, 4589, 14897, 'system', 'initial import');
    perform crm_save_diet_price(null, 'monthly', 'balanced_meal', 'veg', 4714, 5799, 4999, 15512, 'system', 'initial import');
    perform crm_save_diet_price(null, 'monthly', 'balanced_meal', 'non_veg', 4999, 6799, 4999, 16797, 'system', 'initial import');
    perform crm_save_diet_price(null, 'monthly', 'balanced_meal', 'eggtarian', 4999, 5460, 4799, 15258, 'system', 'initial import');
    perform crm_save_diet_price(null, 'monthly', 'balanced_meal', 'vegan', 4799, 5899, 4589, 15297, 'system', 'initial import');
    perform crm_save_diet_price(null, 'monthly', 'ketogenic', 'veg', 6000, 7500, 7500, 21000, 'system', 'initial import');
    perform crm_save_diet_price(null, 'monthly', 'ketogenic', 'non_veg', 6000, 7500, 7500, 21000, 'system', 'initial import');
    perform crm_save_diet_price(null, 'monthly', 'ketogenic', 'eggtarian', 6000, 7500, 7500, 21000, 'system', 'initial import');
    perform crm_save_diet_price(null, 'monthly', 'muscle_gain', 'non_veg', 5130, 7499, 4999, 16999, 'system', 'initial import');
    perform crm_save_diet_price(null, 'monthly', 'mass_bowls', 'veg', 4999, 6999, 5299, 16899, 'system', 'initial import');
    perform crm_save_diet_price(null, 'monthly', 'mass_bowls', 'non_veg', 5130, 7399, 4999, 17528, 'system', 'initial import');
    perform crm_save_diet_price(null, 'monthly', 'mass_bowls', 'eggtarian', 5130, 6420, 5499, 16699, 'system', 'initial import');
    perform crm_save_diet_price(null, 'monthly', 'salads', 'veg', 4399, 4399, 4399, 13197, 'system', 'initial import');
    perform crm_save_diet_price(null, 'monthly', 'salads', 'non_veg', 5499, 5499, 5499, 16497, 'system', 'initial import');
    perform crm_save_diet_price(null, 'monthly', 'salads', 'eggtarian', 4799, 4799, 4799, 14397, 'system', 'initial import');
    perform crm_save_diet_price(null, 'monthly', 'salads', 'vegan', 4499, 4499, 4499, 13497, 'system', 'initial import');
    perform crm_save_diet_price(null, '7_days', 'low_carb_high_protein', 'veg', 1274, 1512, 1232, 3849, 'system', 'initial import');
    perform crm_save_diet_price(null, '7_days', 'low_carb_high_protein', 'non_veg', 1211, 1533, 1351, 4089, 'system', 'initial import');
    perform crm_save_diet_price(null, '7_days', 'low_carb_high_protein', 'eggtarian', 1211, 1267, 1232, 3699, 'system', 'initial import');
    perform crm_save_diet_price(null, '7_days', 'low_carb_high_protein', 'vegan', 1162, 1351, 1162, 3669, 'system', 'initial import');
    perform crm_save_diet_price(null, '7_days', 'balanced_meal', 'veg', 1169, 1421, 1232, 3819, 'system', 'initial import');
    perform crm_save_diet_price(null, '7_days', 'balanced_meal', 'non_veg', 1232, 1582, 1232, 4039, 'system', 'initial import');
    perform crm_save_diet_price(null, '7_days', 'balanced_meal', 'eggtarian', 1232, 1344, 1183, 3749, 'system', 'initial import');
    perform crm_save_diet_price(null, '7_days', 'balanced_meal', 'vegan', 1183, 1442, 1141, 3759, 'system', 'initial import');
    perform crm_save_diet_price(null, '7_days', 'ketogenic', 'veg', 1470, 1750, 1750, 4969, 'system', 'initial import');
    perform crm_save_diet_price(null, '7_days', 'ketogenic', 'non_veg', 1400, 1750, 1750, 4899, 'system', 'initial import');
    perform crm_save_diet_price(null, '7_days', 'ketogenic', 'eggtarian', 1400, 1750, 1750, 4899, 'system', 'initial import');
    perform crm_save_diet_price(null, '7_days', 'muscle_gain', 'non_veg', 1267, 1750, 1232, 4249, 'system', 'initial import');
    perform crm_save_diet_price(null, '7_days', 'mass_bowls', 'veg', 1232, 1701, 1302, 4229, 'system', 'initial import');
    perform crm_save_diet_price(null, '7_days', 'mass_bowls', 'non_veg', 1207, 1722, 1232, 4159, 'system', 'initial import');
    perform crm_save_diet_price(null, '7_days', 'mass_bowls', 'eggtarian', 1207, 1568, 1351, 4119, 'system', 'initial import');
  end if;
end $$;
