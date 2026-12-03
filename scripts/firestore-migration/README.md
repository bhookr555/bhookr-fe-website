# Firestore → Supabase migration

Moves all app data from Firestore to Supabase. **Firebase Auth stays.**
Nothing here deletes or changes Firestore data; Firestore is only read. It stays
as a backup until someone deletes it by hand.

## What goes where

Each Firestore collection becomes a Supabase table with the same documents:
`id` = Firestore document ID, `data` = the whole document (dates as ISO strings),
`firestore_raw` = the document exactly as dumped (type-tagged). Every dumped document
is also copied 1:1 into `firestore_archive`, including collections the app doesn't use.

| Firestore | Supabase |
|---|---|
| users | app_users |
| orders | app_orders |
| payments | app_payments |
| subscriptions | app_subscriptions |
| addresses | user_addresses |
| metadata | app_metadata |
| crm_pipeline, crm_cache, crm_manual_customers, pending_plan_changes, saga_transactions, failed_google_sheets_syncs, idempotency_keys, rate_limits, csrf_tokens, app_errors | same name |

App code reads/writes these through `src/lib/db/docstore.ts`.

## Run order

Needs `.env.local` (or `.env`) with the Firebase Admin and Supabase service-role keys, plus
`SUPABASE_DB_URL` (Supabase → Project Settings → Database → connection string, session pooler).
Run the `.mjs` scripts with **Node 22+** (supabase-js needs native WebSocket), e.g.
`~/.nvm/versions/node/v22.22.3/bin/node scripts/firestore-migration/selftest.mjs`.

1. **Back up Supabase** (before any change):
   `pg_dump "$SUPABASE_DB_URL" -Fc -f ../supabase-backup-$(date +%Y%m%d-%H%M).dump`
2. **Create the tables**: `psql "$SUPABASE_DB_URL" -f supabase/migrations/20261203_firestore_to_supabase.sql`
3. **Self-test the database functions**: `node scripts/firestore-migration/selftest.mjs`
4. **Dump Firestore** (read-only; resumable if the quota runs out):
   `node scripts/firestore-migration/dump.mjs` → writes `../firestore-backup/`
   (outside the repo: it contains customer data. Never commit it.)
5. **Import**: `node scripts/firestore-migration/import.mjs`
6. **Verify, row by row**: `node scripts/firestore-migration/verify.mjs`. It must end with
   `✓ Every dumped document is in Supabase, unchanged.`
7. Deploy the app code from this branch.
8. **Catch-up** for anything written to Firestore between step 4 and the deploy:
   move the first dump aside, run `dump.mjs` again, then `import.mjs` (insert-only:
   adds new documents, never overwrites rows the new app already changed), then
   `verify.mjs`. Rows reported as DIFFERENT were edited in both places; review them by hand.

`import.mjs --overwrite` replaces existing rows with the dump. Use it only while nothing
is writing to Supabase.
