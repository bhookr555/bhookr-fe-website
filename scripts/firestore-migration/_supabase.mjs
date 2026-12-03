// Shared Supabase (service role) client + dump reader for the migration scripts.
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { config } from "dotenv";
import { createClient } from "@supabase/supabase-js";

config({ path: ".env", quiet: true });
config({ path: ".env.local", quiet: true, override: true });

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!url || !key) {
  console.error("Missing NEXT_PUBLIC_SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY");
  process.exit(1);
}
export const supabase = createClient(url, key, { auth: { persistSession: false } });

/** Firestore top-level collection -> Supabase table. Must match the SQL migration. */
export const TABLE_FOR = {
  users: "app_users",
  orders: "app_orders",
  payments: "app_payments",
  subscriptions: "app_subscriptions",
  addresses: "user_addresses",
  metadata: "app_metadata",
  crm_pipeline: "crm_pipeline",
  crm_cache: "crm_cache",
  crm_manual_customers: "crm_manual_customers",
  pending_plan_changes: "pending_plan_changes",
  saga_transactions: "saga_transactions",
  failed_google_sheets_syncs: "failed_google_sheets_syncs",
  idempotency_keys: "idempotency_keys",
  rate_limits: "rate_limits",
  csrf_tokens: "csrf_tokens",
  app_errors: "app_errors",
};

export function dumpDir(arg) {
  const dir = path.resolve(arg || path.join(process.cwd(), "..", "firestore-backup"));
  const manifestPath = path.join(dir, "_manifest.json");
  if (!fs.existsSync(manifestPath)) {
    console.error(`No dump found at ${dir} (missing _manifest.json). Run dump.mjs first.`);
    process.exit(1);
  }
  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
  if (!manifest.finishedAt) {
    console.error("The dump is incomplete (no finishedAt in _manifest.json). Re-run dump.mjs to finish it.");
    process.exit(1);
  }
  return { dir, manifest };
}

export async function* readDump(dir, manifest) {
  for (const [colPath, info] of Object.entries(manifest.collections)) {
    const rl = readline.createInterface({ input: fs.createReadStream(path.join(dir, info.file)), crlfDelay: Infinity });
    for await (const line of rl) if (line.trim()) yield { colPath, doc: JSON.parse(line) };
  }
}

/** Order-insensitive deep equality for JSON values (object key order does not matter). */
export function sameJson(a, b) {
  if (a === b) return true;
  if (typeof a === "number" && typeof b === "number") return a === b;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) return a.length === b.length && a.every((x, i) => sameJson(x, b[i]));
  const ka = Object.keys(a), kb = Object.keys(b);
  return ka.length === kb.length && ka.every((k) => Object.prototype.hasOwnProperty.call(b, k) && sameJson(a[k], b[k]));
}

export function isoOrNull(v) {
  if (typeof v !== "string" && typeof v !== "number") return null;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
