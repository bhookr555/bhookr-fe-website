# Meta Lead Ads → BHOOKR CRM

Capture every lead from **Facebook and Instagram instant forms** (Meta Lead Ads) in the CRM, in its **own "Meta Leads" section**. Meta leads are **not** mixed into the Sales Dashboard, pipeline, UTM counts or reports: they live only in the `meta_leads` table.

---

## 1. How it works

```
Person taps an ad on Facebook / Instagram → fills the instant form
        ▼
Meta ──(webhook "leadgen", IDs only)──► POST /api/webhooks/meta-leads
     1. check X-Hub-Signature-256 (app secret)
     2. insert row in meta_leads (unique on leadgen_id → no duplicates)
     3. reply 200 straight away
     4. after reply: GET answers + campaign / ad set / ad from Graph API
     5. fill the same row: name, phone, email, city … + all raw answers
        utm_source   = facebook | instagram
        utm_medium   = paid_social | organic
        utm_campaign = campaign name (slug)
        utm_term     = ad set name (slug)
        utm_content  = ad name (slug)
        ▼
CRM → sidebar "Meta Leads" (/crm/meta-leads)
   • stats: total, today, 7 days, Facebook vs Instagram, not called yet
   • filters: search, platform, status, form, campaign
   • call / WhatsApp buttons, status (New → Contacted → … → Converted), notes
   • detail panel: every form answer, campaign / ad set / ad, UTM string

Daily safety net: /api/cron/sync-meta-leads
   • retries failed rows (max 5 tries, counted at claim time)
   • reads the last 48 h of leads from every form and adds any the webhook missed
```

## 2. What is built

| File | What it does |
|---|---|
| `supabase/migrations/20261120_meta_lead_ads.sql` | Creates `meta_leads` only. Touches no existing table. |
| `src/lib/meta/lead-ads.ts` | Signature check, Graph API, answer mapping, UTMs, retry and back-fill. |
| `src/app/api/webhooks/meta-leads/route.ts` | `GET` verify handshake, `POST` receives leads. |
| `src/app/api/cron/sync-meta-leads/route.ts` | Daily retry + 48 h back-fill (`?hours=` up to 2160 for a 90-day import). |
| `src/app/api/crm/meta-leads/route.ts` | List + filters + summary stats for the CRM page. |
| `src/app/api/crm/meta-leads/[id]/route.ts` | Update status / notes (auditors read-only). |
| `src/app/crm/(app)/meta-leads/page.tsx` | The "Meta Leads" CRM section. |
| `src/lib/crm/meta-leads.ts` | Shared types and statuses. |
| `src/lib/crm/permissions.ts`, `src/components/crm/sidebar.tsx` | New `meta` module: admin/manager/telecaller write, auditor read. |
| `vercel.json` | Cron daily at 03:30 UTC. |

### Field mapping

Meta sends standard questions with fixed keys (`full_name`, `phone_number`, `email`, `city`, `zip_code` …). Custom questions get a key made from the question text. We match by keyword, so the marketing team can word questions naturally:

| Lead column | Matched when the question key contains |
|---|---|
| name | `full_name` (or `first_name` + `last_name`) |
| phone_number | phone, mobile, whatsapp. Normalised to 10 digits (`+91…` stripped). |
| email | email |
| city / state / pin_code / address | city · state · zip, post_code, pin_code · address |
| age | age, date_of_birth |
| gender | gender |
| goal | goal, objective, looking_for |
| food_preference | veg, food_pref |
| diet | diet, meal_type |
| plan | plan, meals_per_day, package |
| subscription_type | duration, how_long, subscription |

Anything not matched is still kept in `meta_leads.field_data` and shown in the lead's detail panel.

**Tell the marketing team:** always include **Phone number** in the form. It's what telecallers call, and the Call / WhatsApp buttons use it.

---

## 3. Setup on Meta (one time, about 1 hour)

You need **admin access** to the Facebook Page that runs the ads and to the **Meta Business Portfolio** (business.facebook.com) that owns it.

### Step 1 — Create the Meta app
1. Go to https://developers.facebook.com/apps → **Create app**.
2. Use case: **Other** → type **Business**. Connect it to the BHOOKR Business Portfolio.
3. Add the **Webhooks** product.
4. Copy **App settings → Basic → App secret**. This becomes `META_APP_SECRET`.

### Step 2 — Permissions
In the app, request these permissions. Use **App Review → Permissions and features** if they ask for Advanced access.
- `leads_retrieval` (read lead answers)
- `pages_show_list`, `pages_read_engagement`
- `pages_manage_metadata` (subscribe the Page to the webhook)
- `pages_manage_ads`, `ads_management` (needed to read leads from ads)

If the app and the Page sit in the same Business Portfolio, Standard access is usually enough for your own Page. Meta sometimes still asks for Business Verification and App Review. If the dashboard shows that, complete it before going Live.

### Step 3 — A token that does not expire
1. Business Settings → **Users → System users** → Add (role: Admin).
2. **Add assets** → the Facebook Page → full control. Also add the app.
3. **Generate token**: pick the app and tick the permissions from Step 2. Copy it.
4. Exchange it for the Page token. Open Graph API Explorer with the system user token, call `GET /me/accounts`, and copy the `access_token` and `id` of the BHOOKR Page.
   - That token is `META_PAGE_ACCESS_TOKEN`.
   - That id is `META_PAGE_ID`.

### Step 4 — Allow the app to read leads
Business Settings → **Integrations → Leads access** → select the Page → **CRMs** tab → assign the app. Check the **People** tab too, so the system user has access.

### Step 5 — Environment variables (Vercel)
Vercel → Project → Settings → Environment Variables (Production):

| Name | Value |
|---|---|
| `META_APP_SECRET` | From Step 1 |
| `META_VERIFY_TOKEN` | Any long random string you make up, e.g. `openssl rand -hex 24` |
| `META_PAGE_ACCESS_TOKEN` | From Step 3 |
| `META_PAGE_ID` | From Step 3 |
| `CRON_SECRET` | Any long random string. Vercel Cron sends it automatically. |

Redeploy after adding them. These live only in Vercel and are never committed to the repo.

### Step 6 — Connect the webhook
1. App dashboard → **Webhooks** → object **Page** → **Subscribe to this object**.
   - Callback URL: `https://www.bhookr.com/api/webhooks/meta-leads`
   - Verify token: the same `META_VERIFY_TOKEN`
   - Click **Verify and save**. Our `GET` handler answers the challenge.
2. In the Page fields list, subscribe to **`leadgen`**.
3. Subscribe the Page to the app (one call, Graph API Explorer with the Page token):
   ```
   POST /{META_PAGE_ID}/subscribed_apps?subscribed_fields=leadgen
   ```
4. Switch the app to **Live** mode. In Development mode Meta only sends test leads.

### Step 7 — Test
1. Open https://developers.facebook.com/tools/lead-ads-testing → pick the Page and form → **Create lead**.
2. Within a few seconds the lead should appear in CRM → **Meta Leads**.
3. If not, check `meta_leads` (section 6).
4. Delete the test lead from the testing tool afterwards.

### Step 8 — Import older leads (optional)
Meta keeps leads for 90 days. To pull everything from before the webhook existed:
```
curl -H "Authorization: Bearer $CRON_SECRET" \
  "https://www.bhookr.com/api/cron/sync-meta-leads?hours=2160"
```

---

## 4. Database setup

Run `supabase/migrations/20261120_meta_lead_ads.sql` once (Supabase SQL Editor → paste → Run). It creates only `meta_leads`. Safe to run twice.

## 5. Roadmap

### Phase 1 — Capture (built)
- [x] Webhook endpoint with signature check and verify handshake
- [x] Own table `meta_leads` (idempotent on leadgen_id), never written to `leads`
- [x] Graph API fetch → answers, campaign / ad set / ad, clean UTMs
- [x] Daily retry and 48 h back-fill cron; one-off 90-day import
- [x] Separate CRM section "Meta Leads": stats, filters, status, notes, call/WhatsApp, all answers
- [x] Meta app, system user token, Page token (stored in `.env`)
- [ ] Run the migration on Supabase
- [ ] Vercel env vars, deploy, webhook subscription
- [ ] Test lead end to end, then switch the app to Live

### Phase 2 — Next
- [ ] Admin-only "Sync Meta now" button and a health card (failed leads, token check)
- [ ] Alert (email/WhatsApp) to telecallers on a new Meta lead, so they call within 5 minutes
- [ ] "Move to Sales pipeline" button for a qualified Meta lead (copies it into `leads` on purpose)

### Phase 3 — Close the loop with Meta (later)
- [ ] Send conversions back to Meta (Conversions API for CRM: `Lead → Qualified → Converted`), so Meta optimises for paying customers instead of form fills
- [ ] Ad-spend import (Marketing API insights) → cost per lead and cost per conversion per campaign in the CRM
- [ ] Hourly cron (needs Vercel Pro; Hobby allows one run per day)

---

## 6. Operations and troubleshooting

```sql
-- Latest Meta events and their state
select leadgen_id, platform, campaign_name, sync_status, sync_attempts, sync_error, created_at
from meta_leads order by created_at desc limit 20;

-- Anything stuck or failing
select sync_status, count(*) from meta_leads group by sync_status;
```

| Symptom | Likely cause / fix |
|---|---|
| "Verify and save" fails in Meta | `META_VERIFY_TOKEN` differs between Vercel and Meta, or no redeploy after adding env vars |
| Events arrive but `sync_status = failed`, error "Error validating access token" | Page token expired or lost permissions. Generate a new system-user Page token (Step 3). Then run the cron URL to retry. |
| `failed` with "permission" / code 200 or 10 | App missing `leads_retrieval`, or the app is not assigned in **Leads access** (Step 4) |
| No events at all | Page not subscribed (`subscribed_apps`), app still in Development mode, or `leadgen` field not ticked |
| Webhook returns 401 | `META_APP_SECRET` wrong. Meta signs with the secret of the app the webhook belongs to. |
| Lead shows name "Meta lead" | The form has no Full name question |

**Privacy:** Meta leads are personal data. Keep them only in Supabase. Don't export them to sheets or chats, and make sure the instant form has BHOOKR's privacy policy link (Meta requires it).
