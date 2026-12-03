/**
 * Supabase-backed document store: replaces Firestore for app data.
 * (Authentication still uses Firebase Auth.)
 *
 * Each former Firestore collection is a table shaped
 *   { id text primary key, data jsonb, firestore_raw jsonb, created_at, updated_at }
 * (see supabase/migrations/20261203_firestore_to_supabase.sql). `id` is the old
 * Firestore document ID, and `data` holds the whole document, so code that used
 * Firestore documents keeps working with the same fields.
 *
 * Differences from Firestore to keep in mind:
 * - Dates are stored as ISO strings. Reading a date gives a string, not a
 *   Timestamp, so use `new Date(value)` (or toDate() below) instead of `.toDate()`.
 * - `where` comparisons on dates compare ISO strings, which sort correctly.
 *
 * Server-only: uses the service-role client.
 */
import { randomBytes } from "node:crypto";
import { supabaseAdmin } from "@/lib/supabase/server";

export type DocTable =
  | "app_users"
  | "app_orders"
  | "app_payments"
  | "app_subscriptions"
  | "user_addresses"
  | "app_metadata"
  | "crm_pipeline"
  | "crm_cache"
  | "crm_manual_customers"
  | "pending_plan_changes"
  | "saga_transactions"
  | "failed_google_sheets_syncs"
  | "idempotency_keys"
  | "rate_limits"
  | "csrf_tokens"
  | "app_errors";

export type DocData = Record<string, any>;
export interface Doc<T extends DocData = DocData> {
  id: string;
  data: T;
}

type Op = "==" | "!=" | "<" | "<=" | ">" | ">=" | "in";

export class DocStoreError extends Error {
  constructor(message: string, readonly code?: string) {
    super(message);
    this.name = "DocStoreError";
  }
}

/** Dates -> ISO strings, undefined dropped (Firestore ignored undefined with ignoreUndefinedProperties). */
function toJson(value: unknown): DocData {
  return JSON.parse(JSON.stringify(value ?? {}));
}

/** Field path ("a.b.c") -> PostgREST JSON path on `data` ("data->a->b->>c"). */
function jsonPath(field: string): string {
  if (field === "id") return "id";
  const parts = field.split(".");
  const last = parts.pop()!;
  return ["data", ...parts].join("->") + "->>" + last;
}

function asText(v: unknown): string {
  if (v instanceof Date) return v.toISOString();
  return String(v);
}

/** Same shape as Firestore auto IDs: 20 chars of [A-Za-z0-9]. */
export function newDocId(): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const bytes = randomBytes(40);
  let id = "";
  for (let i = 0; i < bytes.length && id.length < 20; i++) {
    const b = bytes[i]!;
    if (b < 248) id += chars[b % 62];
  }
  return id;
}

/** Reads a stored date (ISO string, epoch ms, Date, or old Firestore {seconds}) as a Date. */
export function toDate(value: unknown): Date | null {
  if (value === null || value === undefined || value === "") return null;
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value;
  if (typeof value === "object") {
    const v = value as { toDate?: () => Date; seconds?: number; _seconds?: number };
    if (typeof v.toDate === "function") return v.toDate();
    const s = v.seconds ?? v._seconds;
    if (typeof s === "number") return new Date(s * 1000);
    return null;
  }
  const d = new Date(value as string | number);
  return Number.isNaN(d.getTime()) ? null : d;
}

class Query<T extends DocData> {
  private filters: [string, Op, unknown][] = [];
  private order: { field: string; ascending: boolean } | null = null;
  private max: number | null = null;

  constructor(private readonly table: DocTable) {}

  where(field: string, op: Op, value: unknown): Query<T> {
    this.filters.push([field, op, value]);
    return this;
  }

  orderBy(field: string, direction: "asc" | "desc" = "asc"): Query<T> {
    this.order = { field, ascending: direction === "asc" };
    return this;
  }

  limit(n: number): Query<T> {
    this.max = n;
    return this;
  }

  async get(): Promise<Doc<T>[]> {
    let q = supabaseAdmin.from(this.table).select("id, data");
    for (const [field, op, value] of this.filters) {
      const col = jsonPath(field);
      switch (op) {
        case "==": q = q.eq(col, asText(value)); break;
        case "!=": q = q.neq(col, asText(value)); break;
        case "<": q = q.lt(col, asText(value)); break;
        case "<=": q = q.lte(col, asText(value)); break;
        case ">": q = q.gt(col, asText(value)); break;
        case ">=": q = q.gte(col, asText(value)); break;
        case "in": q = q.in(col, (value as unknown[]).map(asText)); break;
      }
    }
    if (this.order) q = q.order(jsonPath(this.order.field), { ascending: this.order.ascending });
    if (this.max !== null) q = q.limit(this.max);
    const { data, error } = await q;
    if (error) throw new DocStoreError(`${this.table} query failed: ${error.message}`, error.code);
    return (data ?? []) as Doc<T>[];
  }

  async first(): Promise<Doc<T> | null> {
    const rows = await this.limit(1).get();
    return rows[0] ?? null;
  }
}

export class Collection<T extends DocData = DocData> {
  constructor(readonly table: DocTable) {}

  async get(id: string): Promise<Doc<T> | null> {
    const { data, error } = await supabaseAdmin.from(this.table).select("id, data").eq("id", id).maybeSingle();
    if (error) throw new DocStoreError(`${this.table}/${id} read failed: ${error.message}`, error.code);
    return (data as Doc<T> | null) ?? null;
  }

  /** All documents (use only for small tables). */
  async all(): Promise<Doc<T>[]> {
    const rows: Doc<T>[] = [];
    const PAGE = 1000;
    for (let from = 0; ; from += PAGE) {
      const { data, error } = await supabaseAdmin
        .from(this.table)
        .select("id, data")
        .order("id")
        .range(from, from + PAGE - 1);
      if (error) throw new DocStoreError(`${this.table} read failed: ${error.message}`, error.code);
      rows.push(...((data ?? []) as Doc<T>[]));
      if (!data || data.length < PAGE) return rows;
    }
  }

  where(field: string, op: Op, value: unknown): Query<T> {
    return new Query<T>(this.table).where(field, op, value);
  }

  query(): Query<T> {
    return new Query<T>(this.table);
  }

  /** Firestore set(): replaces the document, or deep-merges maps with { merge: true }. */
  async set(id: string, value: Partial<T> | DocData, opts: { merge?: boolean } = {}): Promise<T> {
    return this.write(id, toJson(value), opts.merge ? "merge" : "set");
  }

  /**
   * Firestore update(): the document must exist (throws DocStoreError code "not-found").
   * Each top-level key replaces that field whole; "a.b" keys set only that nested field.
   */
  async update(id: string, patch: Partial<T> | DocData): Promise<T> {
    return this.write(id, toJson(patch), "update");
  }

  /** Firestore add(): creates a document with a new random ID. */
  async add(value: Partial<T> | DocData): Promise<string> {
    const id = newDocId();
    await this.write(id, toJson(value), "set");
    return id;
  }

  async delete(id: string): Promise<void> {
    const { error } = await supabaseAdmin.from(this.table).delete().eq("id", id);
    if (error) throw new DocStoreError(`${this.table}/${id} delete failed: ${error.message}`, error.code);
  }

  async deleteMany(ids: string[]): Promise<void> {
    if (ids.length === 0) return;
    const { error } = await supabaseAdmin.from(this.table).delete().in("id", ids);
    if (error) throw new DocStoreError(`${this.table} delete failed: ${error.message}`, error.code);
  }

  private async write(id: string, data: DocData, mode: "set" | "merge" | "update"): Promise<T> {
    const { data: result, error } = await supabaseAdmin.rpc("docstore_write", {
      p_table: this.table,
      p_id: id,
      p_data: data,
      p_mode: mode,
    });
    if (error) {
      const notFound = error.code === "P0002";
      throw new DocStoreError(
        notFound ? `${this.table}/${id} does not exist` : `${this.table}/${id} write failed: ${error.message}`,
        notFound ? "not-found" : error.code
      );
    }
    return result as T;
  }
}

export function collection<T extends DocData = DocData>(table: DocTable): Collection<T> {
  return new Collection<T>(table);
}

/**
 * Invoice counter (app_metadata/invoice_counter). Starts at 570, so the first invoice is 571.
 * - no argument: atomically increments and returns the new number
 * - customNumber: a custom invoice number was used; raises the counter to it if higher
 */
export async function nextInvoiceNumber(customNumber?: number): Promise<number> {
  const { data, error } = await supabaseAdmin.rpc("next_invoice_number", { p_set: customNumber ?? null });
  if (error) throw new DocStoreError(`invoice counter failed: ${error.message}`, error.code);
  return Number(data);
}

/**
 * `{ id: doc.id, ...doc.data() }`, the shape the Firestore code built. Same order,
 * so an `id` field stored inside the document still wins, exactly as before.
 */
export function flat<T extends DocData>(doc: Doc<T>): T & { id: string } {
  return { id: doc.id, ...doc.data };
}
