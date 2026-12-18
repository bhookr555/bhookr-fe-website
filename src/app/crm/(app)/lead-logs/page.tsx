"use client";

import { useState } from "react";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import {
  AlertCircle,
  ArrowRight,
  Database,
  Facebook,
  Globe,
  History,
  Inbox,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { useDebounce } from "@/hooks/use-debounce";
import { useCrmAccess } from "@/hooks/crm/use-crm-access";
import { TablePagination } from "@/components/crm/table-pagination";
import { LoadingBar, TableRowsSkeleton } from "@/components/crm/skeletons";
import { STATUS_TONE } from "@/components/crm/status-visuals";
import {
  PAYMENT_METHOD_OPTIONS,
  PLAN_TYPE_OPTIONS,
  getStatusMeta,
  normalizeSheetStatus,
} from "@/lib/crm/pipeline";
import { prettyRoleLabel } from "@/lib/crm/permissions";
import {
  LEAD_LOG_FIELDS,
  LEAD_LOG_FIELD_LABELS,
  type LeadLogRow,
  type LeadLogsResponse,
} from "@/lib/crm/lead-logs";

const PAGE_LABELS: Record<string, string> = {
  "/crm/dashboard": "Sales Dashboard",
  "/crm/leads": "Leads",
  "/crm/meta-leads": "Meta Leads",
  "/crm/customers": "Customers",
};

const selectClass =
  "h-10 rounded-crm border border-crm-line bg-crm-surface px-3 text-sm text-crm-ink focus:border-crm-ink focus:outline-none focus:ring-2 focus:ring-crm-ink/10";

function formatWhen(iso: string): { date: string; time: string } {
  const d = new Date(iso);
  return {
    date: d.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric" }),
    time: d.toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", second: "2-digit" }),
  };
}

function pageLabel(path: string | null): string {
  if (!path) return "—";
  if (PAGE_LABELS[path]) return PAGE_LABELS[path];
  if (path.startsWith("/crm/leads/")) return "Lead detail";
  return path.replace(/^\/crm\//, "");
}

/** One old/new value, shown the way the CRM shows it. */
function Value({ row, value }: { row: LeadLogRow; value: string | null }) {
  if (value === null || value === "") return <span className="text-crm-muted">—</span>;

  if (row.field === "status") {
    const key = normalizeSheetStatus(value);
    if (!key) return <span>{value}</span>;
    const meta = getStatusMeta(key);
    return (
      <span
        className={`inline-flex items-center whitespace-nowrap rounded-crm border px-2 py-0.5 text-[11px] font-semibold ${
          STATUS_TONE[meta.value] ?? STATUS_TONE.new
        }`}
      >
        {meta.label}
      </span>
    );
  }
  if (row.field === "amount") {
    const n = Number(value);
    return <span className="tabular-nums">{Number.isFinite(n) ? `₹${n.toLocaleString("en-IN")}` : value}</span>;
  }
  if (row.field === "plan_type") return <span>{PLAN_TYPE_OPTIONS.find((o) => o.value === value)?.label ?? value}</span>;
  if (row.field === "payment_method") return <span>{PAYMENT_METHOD_OPTIONS.find((o) => o.value === value)?.label ?? value}</span>;
  return <span className="line-clamp-3 whitespace-pre-wrap break-words">{value}</span>;
}

export default function LeadLogsPage() {
  const { isSystemAdmin } = useCrmAccess();

  const [search, setSearch] = useState("");
  const [field, setField] = useState("");
  const [by, setBy] = useState("");
  const [source, setSource] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [lead, setLead] = useState<{ key: string; name: string } | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const debouncedSearch = useDebounce(search, 300);
  const resetPage = () => setPage(1);

  const { data, isLoading, isFetching, refetch } = useQuery<LeadLogsResponse>({
    queryKey: ["crm", "lead-logs", debouncedSearch, field, by, source, from, to, lead?.key, page, pageSize],
    queryFn: async () => {
      const qs = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
      if (debouncedSearch) qs.set("search", debouncedSearch);
      if (field) qs.set("field", field);
      if (by) qs.set("by", by);
      if (source) qs.set("source", source);
      if (from) qs.set("from", from);
      if (to) qs.set("to", to);
      if (lead) qs.set("leadId", lead.key);
      const res = await fetch(`/api/crm/lead-logs?${qs}`, { credentials: "include", cache: "no-store" });
      return res.json();
    },
    placeholderData: keepPreviousData,
    enabled: isSystemAdmin,
    refetchOnWindowFocus: false,
  });

  const rows = data?.rows ?? [];
  const total = data?.total ?? 0;
  const filtered = Boolean(debouncedSearch || field || by || source || from || to || lead);
  const clearAll = () => {
    setSearch("");
    setField("");
    setBy("");
    setSource("");
    setFrom("");
    setTo("");
    setLead(null);
    resetPage();
  };

  const headers = ["When", "Lead", "Changed", "Previous value", "", "New value", "Changed by", "Page"];

  return (
    <div className="space-y-5">
      <section className="overflow-hidden rounded-crm border border-crm-line bg-crm-surface shadow-[0_1px_2px_rgba(31,27,24,0.04)]">
        {/* ── Header ───────────────────────────────────────────────────────── */}
        <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-end sm:justify-between sm:p-6">
          <div>
            <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-crm-red-deep">
              <History className="h-3.5 w-3.5" aria-hidden />
              Audit trail
            </p>
            <h1 className="mt-1.5 text-2xl text-crm-ink sm:text-[1.75rem]">
              Lead logs{" "}
              <span className="text-base font-normal text-crm-muted tabular-nums">
                {isLoading ? "" : `${total.toLocaleString("en-IN")} change${total === 1 ? "" : "s"}`}
              </span>
            </h1>
          </div>
          <button
            onClick={() => refetch()}
            disabled={isFetching}
            className="inline-flex h-10 items-center gap-2 self-start rounded-crm border border-crm-line bg-crm-surface px-3.5 text-sm font-medium text-crm-ink transition-colors hover:border-crm-ink disabled:opacity-60 sm:self-auto"
          >
            <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} aria-hidden />
            Refresh
          </button>
        </div>

        {/* ── Filters ──────────────────────────────────────────────────────── */}
        <div className="flex flex-col gap-3 border-t border-crm-line bg-crm-cream/50 px-5 py-4 sm:px-6 lg:flex-row lg:flex-wrap lg:items-center">
          <div className="relative w-full lg:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-crm-muted" aria-hidden />
            <input
              type="search"
              value={search}
              onChange={(e) => { setSearch(e.target.value); resetPage(); }}
              placeholder="Lead name, phone, email…"
              className="h-10 w-full rounded-crm border border-crm-line bg-crm-surface pl-9 pr-3 text-sm text-crm-ink placeholder:text-crm-muted/70 focus:border-crm-ink focus:outline-none focus:ring-2 focus:ring-crm-ink/10"
            />
          </div>
          <select value={field} onChange={(e) => { setField(e.target.value); resetPage(); }} className={selectClass} aria-label="What changed">
            <option value="">All changes</option>
            {LEAD_LOG_FIELDS.map((f) => (
              <option key={f} value={f}>{LEAD_LOG_FIELD_LABELS[f]}</option>
            ))}
          </select>
          <select value={by} onChange={(e) => { setBy(e.target.value); resetPage(); }} className={`${selectClass} lg:max-w-[240px]`} aria-label="Changed by">
            <option value="">Everyone</option>
            {(data?.changers ?? []).map((email) => (
              <option key={email} value={email}>{email}</option>
            ))}
          </select>
          <select value={source} onChange={(e) => { setSource(e.target.value); resetPage(); }} className={selectClass} aria-label="Lead source">
            <option value="">All leads</option>
            <option value="website">Website leads</option>
            <option value="meta">Meta ad leads</option>
          </select>
          <div className="flex items-center gap-2">
            <input type="date" value={from} max={to || undefined} onChange={(e) => { setFrom(e.target.value); resetPage(); }} className={selectClass} aria-label="From date" />
            <span className="text-xs text-crm-muted">to</span>
            <input type="date" value={to} min={from || undefined} onChange={(e) => { setTo(e.target.value); resetPage(); }} className={selectClass} aria-label="To date" />
          </div>
          {filtered && (
            <button onClick={clearAll} className="inline-flex h-10 items-center gap-1.5 px-2 text-xs font-semibold text-crm-red hover:underline">
              <X className="h-3.5 w-3.5" aria-hidden />
              Clear filters
            </button>
          )}
        </div>

        {lead && (
          <div className="flex items-center gap-2 border-t border-crm-line bg-crm-surface px-5 py-2.5 text-sm sm:px-6">
            <span className="text-crm-muted">Showing the full history of</span>
            <span className="font-semibold text-crm-ink">{lead.name}</span>
            <button onClick={() => { setLead(null); resetPage(); }} className="ml-1 inline-flex items-center gap-1 text-xs font-semibold text-crm-red hover:underline">
              <X className="h-3.5 w-3.5" aria-hidden />
              Show all leads
            </button>
          </div>
        )}

        {/* ── Banners ──────────────────────────────────────────────────────── */}
        {data?.setupRequired && (
          <div className="mx-5 my-4 flex items-start gap-3 rounded-crm border border-crm-line bg-crm-cream p-4 sm:mx-6">
            <Database className="mt-0.5 h-4 w-4 shrink-0 text-crm-red" aria-hidden />
            <p className="text-sm text-crm-ink-soft">{data.error}</p>
          </div>
        )}
        {data && !data.success && !data.setupRequired && (
          <div className="mx-5 my-4 flex items-start gap-3 rounded-crm border border-crm-red/30 bg-crm-red-soft p-3 sm:mx-6">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-crm-red-deep" aria-hidden />
            <p className="text-sm text-crm-red-deep">{data.error || "Could not load lead logs."}</p>
          </div>
        )}

        {/* ── Table ────────────────────────────────────────────────────────── */}
        <div className="border-t border-crm-line">
          <LoadingBar active={isFetching && !isLoading} label="Loading lead logs" />
        </div>
        <div className="crm-scroll overflow-x-auto" aria-busy={isFetching}>
          <table className={`min-w-full border-collapse text-sm transition-opacity duration-150 ${isFetching && !isLoading ? "opacity-60" : ""}`}>
            <thead>
              <tr className="bg-crm-cream">
                {headers.map((h, i) => (
                  <th
                    key={i}
                    scope="col"
                    className={`whitespace-nowrap border-b border-b-crm-line px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-crm-muted ${h === "" ? "w-6 px-0" : ""}`}
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-crm-line">
              {isLoading ? (
                <TableRowsSkeleton rows={8} columns={headers.length} widths={[110, 160, 110, 120, 16, 120, 170, 110]} />
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={headers.length} className="px-4 py-16">
                    <div className="mx-auto flex max-w-md flex-col items-center text-center">
                      <span className="flex h-12 w-12 items-center justify-center rounded-crm bg-crm-cream-deep text-crm-ink-soft">
                        <Inbox className="h-5 w-5" aria-hidden />
                      </span>
                      <p className="crm-display mt-4 text-lg text-crm-ink">
                        {filtered ? "No changes match these filters" : "No lead changes recorded yet"}
                      </p>
                      <p className="mt-1 text-sm text-crm-muted">
                        Every status, sale and note change made in the CRM appears here.
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                rows.map((r) => {
                  const when = formatWhen(r.created_at);
                  const name = r.lead_name || r.lead_email || r.lead_phone || r.lead_key;
                  const contact = [r.lead_phone, r.lead_email].filter(Boolean).join(" · ");
                  return (
                    <tr key={r.id} className="align-top transition-colors hover:bg-crm-cream/40">
                      <td className="whitespace-nowrap px-4 py-3">
                        <p className="font-medium tabular-nums text-crm-ink">{when.date}</p>
                        <p className="text-xs tabular-nums text-crm-muted">{when.time}</p>
                      </td>
                      <td className="px-4 py-3">
                        <button
                          onClick={() => { setLead({ key: r.lead_id || r.lead_key, name }); resetPage(); }}
                          className="text-left font-semibold text-crm-ink hover:text-crm-red hover:underline"
                          title="Show this lead's full history"
                        >
                          {name}
                        </button>
                        {contact && <p className="text-xs text-crm-muted">{contact}</p>}
                        {r.lead_source && r.lead_source !== "unknown" && (
                          <span className="mt-1 inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-wider text-crm-muted">
                            {r.lead_source === "meta" ? <Facebook className="h-3 w-3" aria-hidden /> : <Globe className="h-3 w-3" aria-hidden />}
                            {r.lead_source === "meta" ? "Meta ad" : "Website"}
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <p className="font-medium text-crm-ink">{LEAD_LOG_FIELD_LABELS[r.field] ?? r.field}</p>
                        {r.action !== "update" && (
                          <p className="text-xs text-crm-muted">{r.action === "note_added" ? "Note added" : r.action === "created" ? "Added in CRM" : "Reset to New"}</p>
                        )}
                      </td>
                      <td className="max-w-[260px] px-4 py-3 text-crm-ink-soft">
                        {r.action === "note_added" ? <span className="text-crm-muted">—</span> : <Value row={r} value={r.old_value} />}
                      </td>
                      <td className="w-6 px-0 py-3 text-crm-muted">
                        <ArrowRight className="mt-0.5 h-4 w-4" aria-hidden />
                      </td>
                      <td className="max-w-[300px] px-4 py-3 text-crm-ink">
                        <Value row={r} value={r.new_value} />
                      </td>
                      <td className="px-4 py-3">
                        <p className="text-crm-ink">{r.changed_by_email || "—"}</p>
                        {r.changed_by_role && <p className="text-xs text-crm-muted">{prettyRoleLabel(r.changed_by_role)}</p>}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-crm-ink-soft">{pageLabel(r.page)}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {!isLoading && total > 0 && (
          <TablePagination
            page={page}
            pageSize={pageSize}
            total={total}
            onPageChange={(p) => setPage(Math.min(Math.max(1, p), Math.max(1, Math.ceil(total / pageSize))))}
            onPageSizeChange={(s) => { setPageSize(s); resetPage(); }}
            itemLabel="changes"
          />
        )}
      </section>
    </div>
  );
}
