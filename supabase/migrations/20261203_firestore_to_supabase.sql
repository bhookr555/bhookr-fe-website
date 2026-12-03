-- ==============================================================================
-- BHOOKR - Move all Firestore data to Supabase (Firebase Auth stays on Firebase)
--
-- Every Firestore collection the app uses becomes one table with the same shape:
--   id            text  primary key   -- the Firestore document ID, unchanged
--   data          jsonb               -- the whole document (timestamps as ISO strings)
--   firestore_raw jsonb               -- the document exactly as dumped, type-tagged
--                                        (null for rows created after the migration)
--   created_at / updated_at
-- Storing the whole document means no field can be lost, including fields the code
-- no longer reads. Fields the app filters on get expression indexes.
--
-- firestore_archive additionally holds EVERY dumped document from EVERY collection
-- path (including ones the app does not use), so the import can be checked 1:1
-- against the dump.
--
-- Firestore names that clash with existing CRM tables get an app_ prefix:
--   orders -> app_orders, subscriptions -> app_subscriptions,
--   users  -> app_users,  payments      -> app_payments,  metadata -> app_metadata,
--   addresses -> user_addresses.
--
-- RLS is on with no policies: only the service role (server code) can read/write.
-- Safe to run more than once. Does not change or delete any existing table or row.
-- ==============================================================================

-- ── Helpers ──────────────────────────────────────────────────────────────────

-- Deep merge for Firestore-style set(..., { merge: true }): nested
-- objects merge key by key; anything else (including arrays) is replaced.
create or replace function jsonb_deep_merge(a jsonb, b jsonb)
returns jsonb language plpgsql immutable as $$
declare
  k text;
  v jsonb;
  result jsonb;
begin
  if jsonb_typeof(a) is distinct from 'object' or jsonb_typeof(b) is distinct from 'object' then
    return b;
  end if;
  result := a;
  for k, v in select * from jsonb_each(b) loop
    if jsonb_typeof(result -> k) = 'object' and jsonb_typeof(v) = 'object' then
      result := result || jsonb_build_object(k, jsonb_deep_merge(result -> k, v));
    else
      result := result || jsonb_build_object(k, v);
    end if;
  end loop;
  return result;
end $$;

-- ── Collection tables ────────────────────────────────────────────────────────

do $$
declare
  t text;
begin
  foreach t in array array[
    'app_users', 'app_orders', 'app_payments', 'app_subscriptions', 'user_addresses',
    'app_metadata', 'crm_pipeline', 'crm_cache', 'crm_manual_customers',
    'pending_plan_changes', 'saga_transactions', 'failed_google_sheets_syncs',
    'idempotency_keys', 'rate_limits', 'csrf_tokens', 'app_errors'
  ] loop
    execute format($f$
      create table if not exists %1$I (
        id            text primary key,
        data          jsonb not null default '{}'::jsonb,
        firestore_raw jsonb,
        created_at    timestamptz not null default now(),
        updated_at    timestamptz not null default now()
      )$f$, t);
    execute format('alter table %I enable row level security', t);
    execute format('drop trigger if exists %1$I on %2$I', t || '_updated_at', t);
    execute format(
      'create trigger %1$I before update on %2$I for each row execute function update_updated_at_column()',
      t || '_updated_at', t);
  end loop;
end $$;

-- Indexes for the fields the app queries on (see src/lib/db/docstore.ts callers)
create index if not exists app_users_email_idx            on app_users ((data->>'email'));
create index if not exists app_orders_user_idx            on app_orders ((data->>'userId'), (data->>'createdAt') desc);
create index if not exists app_orders_status_idx          on app_orders ((data->>'status'), (data->>'createdAt'));
create index if not exists app_orders_customer_email_idx  on app_orders ((data->>'customerEmail'));
create index if not exists app_orders_rzp_payment_idx     on app_orders ((data->'razorpayData'->>'razorpayPaymentId'));
create index if not exists app_payments_order_idx         on app_payments ((data->>'orderId'));
create index if not exists app_subscriptions_user_idx     on app_subscriptions ((data->>'userId'), (data->>'createdAt') desc);
create index if not exists app_subscriptions_order_idx    on app_subscriptions ((data->>'orderId'));
create index if not exists app_subscriptions_email_idx    on app_subscriptions ((data->>'email'));
create index if not exists app_subscriptions_status_idx   on app_subscriptions ((data->>'status'), (data->>'endDate'));
create index if not exists user_addresses_user_idx        on user_addresses ((data->>'userId'));
create index if not exists idempotency_keys_expires_idx   on idempotency_keys ((data->>'expiresAt'));
create index if not exists app_errors_lookup_idx          on app_errors ((data->>'category'), (data->>'severity'), (data->>'timestamp'));

-- ── Archive: every dumped document, 1:1 with the dump ───────────────────────

create table if not exists firestore_archive (
  path             text primary key,      -- full Firestore path, e.g. orders/abc or users/u1/carts/c1
  collection_path  text not null,          -- e.g. orders or users/u1/carts
  doc_id           text not null,
  data             jsonb not null,
  firestore_raw    jsonb not null,
  fs_create_time   timestamptz,
  fs_update_time   timestamptz,
  imported_at      timestamptz not null default now()
);
create index if not exists firestore_archive_collection_idx on firestore_archive (collection_path);
alter table firestore_archive enable row level security;

-- ── Atomic document writes (called through supabase.rpc) ────────────────────

-- Allow-list so the RPCs below can never touch other tables.
create or replace function docstore_assert_table(p_table text)
returns void language plpgsql immutable as $$
begin
  if p_table not in (
    'app_users', 'app_orders', 'app_payments', 'app_subscriptions', 'user_addresses',
    'app_metadata', 'crm_pipeline', 'crm_cache', 'crm_manual_customers',
    'pending_plan_changes', 'saga_transactions', 'failed_google_sheets_syncs',
    'idempotency_keys', 'rate_limits', 'csrf_tokens', 'app_errors'
  ) then
    raise exception 'docstore: table % is not allowed', p_table;
  end if;
end $$;

-- Sets one nested field, creating missing parent objects (Firestore "a.b.c" paths).
create or replace function jsonb_set_path(target jsonb, path text[], value jsonb)
returns jsonb language plpgsql immutable as $$
declare
  head text;
  child jsonb;
begin
  if coalesce(array_length(path, 1), 0) = 0 then
    return value;
  end if;
  head := path[1];
  if jsonb_typeof(target) is distinct from 'object' then
    target := '{}'::jsonb;
  end if;
  child := target -> head;
  return target || jsonb_build_object(head, jsonb_set_path(coalesce(child, '{}'::jsonb), path[2:], value));
end $$;

-- Same semantics as Firestore:
--   p_mode = 'set'    : set(id, data)                  replace the whole document
--   p_mode = 'merge'  : set(id, data, { merge: true }) deep-merge maps, replace everything else
--   p_mode = 'update' : update(id, patch)              document must exist; each top-level key
--                       replaces that field whole; "a.b" keys set only that nested field
create or replace function docstore_write(p_table text, p_id text, p_data jsonb, p_mode text default 'set')
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  result jsonb;
  current jsonb;
  k text;
  v jsonb;
begin
  perform docstore_assert_table(p_table);
  if jsonb_typeof(p_data) is distinct from 'object' then
    raise exception 'docstore: data must be a JSON object';
  end if;

  if p_mode = 'update' then
    execute format('select data from %I where id = $1 for update', p_table) into current using p_id;
    if current is null then
      raise exception 'docstore: %/% does not exist', p_table, p_id using errcode = 'P0002';
    end if;
    for k, v in select * from jsonb_each(p_data) loop
      if position('.' in k) > 0 then
        current := jsonb_set_path(current, string_to_array(k, '.'), v);
      else
        current := current || jsonb_build_object(k, v);
      end if;
    end loop;
    execute format('update %I set data = $2 where id = $1 returning data', p_table)
      into result using p_id, current;
  elsif p_mode = 'merge' then
    execute format(
      'insert into %I as t (id, data) values ($1, $2)
       on conflict (id) do update set data = jsonb_deep_merge(t.data, excluded.data)
       returning data', p_table)
      into result using p_id, p_data;
  elsif p_mode = 'set' then
    execute format(
      'insert into %I as t (id, data) values ($1, $2)
       on conflict (id) do update set data = excluded.data
       returning data', p_table)
      into result using p_id, p_data;
  else
    raise exception 'docstore: unknown mode %', p_mode;
  end if;
  return result;
end $$;

-- Invoice counter (replaces the Firestore transaction on metadata/invoice_counter).
-- Same rules as before: the counter starts at 570 (first invoice 571).
--   p_set null : increments and returns the new number (row-locked, so concurrent
--                calls never get the same number)
--   p_set n    : a custom invoice number was used; moves the counter up to n only
--                if n is higher, and returns the counter value
create or replace function next_invoice_number(p_set bigint default null)
returns bigint language plpgsql security definer set search_path = public as $$
declare
  n bigint;
begin
  insert into app_metadata (id, data) values ('invoice_counter', jsonb_build_object('lastNumber', 570))
  on conflict (id) do nothing;
  if p_set is not null then
    update app_metadata
      set data = jsonb_set(data, '{lastNumber}',
        to_jsonb(greatest(coalesce((data->>'lastNumber')::bigint, 570), p_set)))
      where id = 'invoice_counter'
      returning (data->>'lastNumber')::bigint into n;
  else
    update app_metadata
      set data = jsonb_set(data, '{lastNumber}', to_jsonb(coalesce((data->>'lastNumber')::bigint, 570) + 1))
      where id = 'invoice_counter'
      returning (data->>'lastNumber')::bigint into n;
  end if;
  return n;
end $$;

revoke all on function docstore_write(text, text, jsonb, text) from public, anon, authenticated;
revoke all on function next_invoice_number(bigint) from public, anon, authenticated;
grant execute on function docstore_write(text, text, jsonb, text) to service_role;
grant execute on function next_invoice_number(bigint) to service_role;
