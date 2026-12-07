"use client";

import { useEffect, useMemo, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertCircle,
  Copy,
  Database,
  Eye,
  Facebook,
  Inbox,
  Instagram,
  LoaderCircle,
  Megaphone,
  MessageCircle,
  Phone,
  RefreshCw,
  Search,
  X,
} from "lucide-react";
import { getCurrentRole, type CrmRole } from "@/lib/crm/auth";
import { loadPermissions } from "@/lib/crm/permissions";
import { useDebounce } from "@/hooks/use-debounce";
import { TablePagination, DEFAULT_PAGE_SIZE } from "@/components/crm/table-pagination";
import { LoadingBar, Shimmer, TableRowsSkeleton } from "@/components/crm/skeletons";
import {
  META_LEAD_STATUSES,
  metaStatusMeta,
  metaUtmString,
  questionLabel,
  type MetaLeadRow,
  type MetaLeadsListResponse,
} from "@/lib/crm/meta-leads";

const QUERY_KEY = ["crm", "meta-leads"] as const;

function formatDate(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

async function copyText(text: string, label = "Copied") {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(label);
  } catch {
    toast.error("Could not copy");
  }
}

async function patchLead(id: string, body: { crmStatus?: string; crmNotes?: string | null }) {
  const res = await fetch(`/api/crm/meta-leads/${id}`, {
    method: "PATCH",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.success) throw new Error(json.error || "Could not save");
  return json.lead as Pick<MetaLeadRow, "id" | "crm_status" | "crm_notes" | "crm_updated_by" | "crm_updated_at">;
}

export default function MetaLeadsPage() {
  const role = useMemo<CrmRole | null>(() => (typeof window === "undefined" ? null : getCurrentRole()), []);
  const accessLevel = useMemo(() => {
    if (!role || typeof window === "undefined") return "none";
    return loadPermissions()[role]?.meta ?? "none";
  }, [role]);
  const canWrite = accessLevel === "write" && role !== "auditor";

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE);
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search, 300);
  const [platform, setPlatform] = useState<"" | "facebook" | "instagram">("");
  const [status, setStatus] = useState("");
  const [form, setForm] = useState("");
  const [campaign, setCampaign] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const queryClient = useQueryClient();

  const { data, isLoading, isFetching, refetch } = useQuery<MetaLeadsListResponse>({
    queryKey: [...QUERY_KEY, page, pageSize, debouncedSearch, platform, status, form, campaign],
    queryFn: async () => {
      const qs = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
      if (debouncedSearch) qs.set("search", debouncedSearch);
      if (platform) qs.set("platform", platform);
      if (status) qs.set("status", status);
      if (form) qs.set("form", form);
      if (campaign) qs.set("campaign", campaign);
      const res = await fetch(`/api/crm/meta-leads?${qs}`, { credentials: "include", cache: "no-store" });
      return res.json();
    },
    placeholderData: keepPreviousData,
    enabled: accessLevel !== "none",
    refetchInterval: 60_000,
  });

  const rows = data?.rows ?? [];
  const total = data?.total ?? 0;
  const summary = data?.summary;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const openLead = rows.find((r) => r.id === openId) ?? null;
  const resetPage = () => setPage(1);

  const applyUpdate = (updated: Partial<MetaLeadRow> & { id: string }) => {
    queryClient.setQueriesData<MetaLeadsListResponse>({ queryKey: QUERY_KEY }, (old) =>
      old?.rows ? { ...old, rows: old.rows.map((r) => (r.id === updated.id ? { ...r, ...updated } : r)) } : old
    );
    queryClient.invalidateQueries({ queryKey: QUERY_KEY });
  };

  const changeStatus = async (lead: MetaLeadRow, next: string) => {
    if (next === lead.crm_status) return;
    setSavingId(lead.id);
    try {
      applyUpdate(await patchLead(lead.id, { crmStatus: next }));
      toast.success(`Marked ${metaStatusMeta(next).label}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save");
    } finally {
      setSavingId(null);
    }
  };

  if (accessLevel === "none") {
    return (
      <div className="flex min-h-[320px] flex-col items-center justify-center rounded-crm border border-crm-line bg-crm-surface p-8 text-center">
        <span className="flex h-12 w-12 items-center justify-center rounded-crm bg-crm-cream-deep text-crm-ink-soft">
          <Megaphone className="h-5 w-5" aria-hidden />
        </span>
        <p className="crm-display mt-4 text-lg text-crm-ink">No access to Meta leads</p>
        <p className="mt-1 text-sm text-crm-muted">Ask an admin to enable this module for your role in Settings.</p>
      </div>
    );
  }

  const selectClass =
    "h-10 rounded-crm border border-crm-line bg-crm-surface px-3 text-sm text-crm-ink focus:border-crm-ink focus:outline-none focus:ring-2 focus:ring-crm-ink/10";

  return (
    <div className="space-y-5">
      {/* ── Stats ─────────────────────────────────────────────────────────── */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {[
          { label: "Total leads", value: summary?.total },
          { label: "Today", value: summary?.today },
          { label: "Last 7 days", value: summary?.last7Days },
          { label: "Facebook", value: summary?.facebook, icon: Facebook },
          { label: "Instagram", value: summary?.instagram, icon: Instagram },
          { label: "Not called yet", value: summary?.byStatus?.new ?? 0, accent: true },
        ].map((s) => (
          <div key={s.label} className="rounded-crm border border-crm-line bg-crm-surface p-4">
            <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.12em] text-crm-muted">
              {s.icon && <s.icon className="h-3.5 w-3.5" aria-hidden />}
              {s.label}
            </p>
            {isLoading ? (
              <Shimmer className="mt-2.5 h-7 w-14" />
            ) : (
              <p className={`mt-1.5 text-2xl font-semibold tabular-nums ${s.accent && s.value ? "text-crm-red" : "text-crm-ink"}`}>
                {s.value ?? 0}
              </p>
            )}
          </div>
        ))}
      </div>

      <section className="overflow-hidden rounded-crm border border-crm-line bg-crm-surface shadow-[0_1px_2px_rgba(31,27,24,0.04)]">
        {/* ── Header ───────────────────────────────────────────────────────── */}
        <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-end sm:justify-between sm:p-6">
          <div>
            <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-crm-red-deep">
              <Megaphone className="h-3.5 w-3.5" aria-hidden />
              Facebook &amp; Instagram ads
            </p>
            <h1 className="mt-1.5 text-2xl text-crm-ink sm:text-[1.75rem]">Meta leads</h1>
            <p className="mt-1.5 text-xs text-crm-muted">
              Instant-form leads from Meta ads, with campaign, ad set and ad as UTMs. Kept separate from the Sales Dashboard.
              {summary?.lastReceivedAt && <> Last lead: {formatDate(summary.lastReceivedAt)}.</>}
            </p>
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
        <div className="flex flex-col gap-3 border-t border-crm-line bg-crm-cream/50 px-5 py-4 sm:px-6 lg:flex-row lg:items-center">
          <div className="relative w-full lg:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-crm-muted" aria-hidden />
            <input
              type="search"
              value={search}
              onChange={(e) => { setSearch(e.target.value); resetPage(); }}
              placeholder="Name, phone, email, city…"
              className="h-10 w-full rounded-crm border border-crm-line bg-crm-surface pl-9 pr-3 text-sm text-crm-ink placeholder:text-crm-muted/70 focus:border-crm-ink focus:outline-none focus:ring-2 focus:ring-crm-ink/10"
            />
          </div>
          <div className="inline-flex h-10 shrink-0 overflow-hidden rounded-crm border border-crm-line bg-crm-surface">
            {([["", "All"], ["facebook", "Facebook"], ["instagram", "Instagram"]] as const).map(([v, label]) => (
              <button
                key={label}
                onClick={() => { setPlatform(v); resetPage(); }}
                aria-pressed={platform === v}
                className={`px-3 text-xs font-medium transition-colors ${platform === v ? "bg-crm-ink text-white" : "text-crm-ink-soft hover:text-crm-ink"}`}
              >
                {label}
              </button>
            ))}
          </div>
          <select value={status} onChange={(e) => { setStatus(e.target.value); resetPage(); }} className={selectClass} aria-label="Status">
            <option value="">All statuses</option>
            {META_LEAD_STATUSES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label} ({summary?.byStatus?.[s.value] ?? 0})
              </option>
            ))}
          </select>
          <select value={form} onChange={(e) => { setForm(e.target.value); resetPage(); }} className={`${selectClass} lg:max-w-[220px]`} aria-label="Form">
            <option value="">All forms</option>
            {summary?.forms.map((f) => (
              <option key={f.id} value={f.id}>{f.name} ({f.count})</option>
            ))}
          </select>
          <select value={campaign} onChange={(e) => { setCampaign(e.target.value); resetPage(); }} className={`${selectClass} lg:max-w-[220px]`} aria-label="Campaign">
            <option value="">All campaigns</option>
            {summary?.campaigns.map((c) => (
              <option key={c.name} value={c.name}>{c.name} ({c.count})</option>
            ))}
          </select>
        </div>

        {/* ── Banners ──────────────────────────────────────────────────────── */}
        {data?.setupRequired && (
          <div className="mx-5 my-4 flex items-start gap-3 rounded-crm border border-crm-line bg-crm-cream p-4 sm:mx-6">
            <Database className="mt-0.5 h-4 w-4 shrink-0 text-crm-red" aria-hidden />
            <p className="text-sm text-crm-ink-soft">
              One-time setup: run <code className="rounded-[3px] bg-crm-cream-deep px-1 py-0.5 text-xs">supabase/migrations/20261120_meta_lead_ads.sql</code> in the Supabase SQL editor, then Refresh.
            </p>
          </div>
        )}
        {data && !data.success && !data.setupRequired && (
          <div className="mx-5 my-4 flex items-start gap-3 rounded-crm border border-crm-red/30 bg-crm-red-soft p-3 sm:mx-6">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-crm-red-deep" aria-hidden />
            <p className="text-sm text-crm-red-deep">{data.error || "Could not load Meta leads."}</p>
          </div>
        )}
        {!!summary?.failed && (
          <div className="mx-5 my-4 flex items-start gap-3 rounded-crm border border-crm-red/30 bg-crm-red-soft p-3 sm:mx-6">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-crm-red-deep" aria-hidden />
            <p className="text-sm text-crm-red-deep">
              {summary.failed} lead{summary.failed === 1 ? "" : "s"} from Meta couldn&apos;t be loaded yet (token or permission issue). They retry automatically every day.
            </p>
          </div>
        )}

        {/* ── Table ────────────────────────────────────────────────────────── */}
        <div className="border-t border-crm-line">
          <LoadingBar active={isFetching && !isLoading} label="Loading Meta leads" />
        </div>
        <div className="crm-scroll overflow-x-auto" aria-busy={isFetching}>
          <table
            className={`min-w-full border-collapse text-sm transition-opacity duration-150 ${
              isFetching && !isLoading ? "opacity-60" : ""
            }`}
          >
            <thead>
              <tr className="bg-crm-cream">
                {["#", "Lead", "Phone", "Platform", "Campaign / UTM", "Form", "Status", "Received"].map((h, i, arr) => (
                  <th
                    key={h}
                    scope="col"
                    className={`whitespace-nowrap border-b border-r border-b-crm-line border-r-crm-line/50 px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-crm-muted ${i === arr.length - 1 ? "border-r-0" : ""}`}
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-crm-line">
              {isLoading ? (
                <TableRowsSkeleton rows={8} columns={8} widths={[24, 150, 110, 80, 180, 140, 110, 120]} />
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-4 py-16">
                    <div className="mx-auto flex max-w-md flex-col items-center text-center">
                      <span className="flex h-12 w-12 items-center justify-center rounded-crm bg-crm-cream-deep text-crm-ink-soft">
                        <Inbox className="h-5 w-5" aria-hidden />
                      </span>
                      <p className="crm-display mt-4 text-lg text-crm-ink">No Meta leads {debouncedSearch || platform || status || form || campaign ? "match these filters" : "yet"}</p>
                      <p className="mt-1 text-sm text-crm-muted">New Facebook and Instagram form leads appear here within seconds.</p>
                    </div>
                  </td>
                </tr>
              ) : (
                rows.map((row, i) => (
                  <tr key={row.id} onClick={() => setOpenId(row.id)} className="cursor-pointer align-top transition-colors hover:bg-crm-cream/70">
                    <Cell className="text-xs tabular-nums text-crm-muted">{(page - 1) * pageSize + i + 1}</Cell>
                    <Cell>
                      <div className="font-semibold text-crm-ink">{row.name || "Unnamed lead"}</div>
                      <div className="mt-0.5 text-[11px] text-crm-muted">{[row.email, row.city].filter(Boolean).join(" · ") || "—"}</div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setOpenId(row.id);
                        }}
                        className="mt-2 inline-flex h-7 items-center gap-1.5 rounded-crm bg-crm-red px-2.5 text-[11px] font-semibold text-white transition-colors hover:bg-crm-red-hover focus:outline-none focus-visible:ring-2 focus-visible:ring-crm-red/30"
                        aria-label={`View detailed lead for ${row.name || "this lead"}`}
                      >
                        <Eye className="h-3.5 w-3.5" aria-hidden />
                        View detailed lead
                      </button>
                    </Cell>
                    <Cell>
                      <PhoneActions phone={row.phone} />
                    </Cell>
                    <Cell>
                      <PlatformBadge platform={row.platform} organic={row.is_organic} />
                    </Cell>
                    <Cell>
                      <div className="max-w-[240px] truncate font-medium text-crm-ink" title={row.campaign_name ?? ""}>
                        {row.campaign_name || (row.is_organic ? "Organic" : "—")}
                      </div>
                      <div className="mt-0.5 max-w-[240px] truncate font-mono text-[11px] text-crm-muted" title={metaUtmString(row)}>
                        {[row.utm_term, row.utm_content].filter(Boolean).join(" / ") || row.utm_medium}
                      </div>
                    </Cell>
                    <Cell>
                      <div className="max-w-[200px] truncate text-xs text-crm-ink-soft" title={row.form_name ?? ""}>{row.form_name || "—"}</div>
                    </Cell>
                    <Cell>
                      <span onClick={(e) => e.stopPropagation()}>
                        <StatusSelect value={row.crm_status} disabled={!canWrite} saving={savingId === row.id} onChange={(v) => changeStatus(row, v)} />
                      </span>
                    </Cell>
                    <Cell className="text-xs tabular-nums text-crm-ink-soft" last>
                      {formatDate(row.meta_created_at)}
                    </Cell>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>

        {total > 0 && (
          <TablePagination
            page={Math.min(page, totalPages)}
            pageSize={pageSize}
            total={total}
            itemLabel="leads"
            onPageChange={(p) => setPage(Math.min(Math.max(1, p), totalPages))}
            onPageSizeChange={(size) => { setPageSize(size); setPage(1); }}
          />
        )}
      </section>

      {openLead && (
        <LeadDrawer
          lead={openLead}
          canWrite={canWrite}
          onClose={() => setOpenId(null)}
          savingStatus={savingId === openLead.id}
          onStatus={(v) => changeStatus(openLead, v)}
          onSaved={applyUpdate}
        />
      )}
    </div>
  );
}

// ── Pieces ────────────────────────────────────────────────────────────────────

function Cell({ children, className = "", last = false }: { children: React.ReactNode; className?: string; last?: boolean }) {
  return (
    <td className={`whitespace-nowrap px-4 py-3.5 text-crm-ink ${last ? "" : "border-r border-crm-line/40"} ${className}`}>
      {children}
    </td>
  );
}

function PlatformBadge({ platform, organic }: { platform: string | null; organic?: boolean | null }) {
  const ig = platform === "instagram";
  const Icon = ig ? Instagram : Facebook;
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-crm border px-2 py-1 text-[11px] font-medium ${
        ig ? "border-pink-200 bg-pink-50 text-pink-800" : "border-blue-200 bg-blue-50 text-blue-800"
      }`}
    >
      <Icon className="h-3.5 w-3.5" aria-hidden />
      {ig ? "Instagram" : "Facebook"}
      {organic && <span className="text-[10px] opacity-70">· organic</span>}
    </span>
  );
}

function PhoneActions({ phone }: { phone: string | null }) {
  if (!phone) return <span className="text-xs text-crm-muted">—</span>;
  const full = phone.length === 10 ? `91${phone}` : phone;
  const btn =
    "inline-flex h-7 w-7 items-center justify-center rounded-crm border border-crm-line bg-crm-surface text-crm-ink-soft transition-colors hover:border-crm-ink hover:text-crm-ink";
  return (
    <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
      <span className="font-mono text-xs text-crm-ink">{phone}</span>
      <a href={`tel:+${full}`} className={btn} title="Call" aria-label={`Call ${phone}`}>
        <Phone className="h-3.5 w-3.5" aria-hidden />
      </a>
      <a href={`https://wa.me/${full}`} target="_blank" rel="noopener noreferrer" className={btn} title="WhatsApp" aria-label={`WhatsApp ${phone}`}>
        <MessageCircle className="h-3.5 w-3.5" aria-hidden />
      </a>
    </div>
  );
}

function StatusSelect({
  value,
  disabled,
  saving,
  onChange,
}: {
  value: string;
  disabled?: boolean;
  saving?: boolean;
  onChange: (v: string) => void;
}) {
  const meta = metaStatusMeta(value);
  return (
    <span className="inline-flex items-center gap-2">
    <select
      value={meta.value}
      disabled={disabled || saving}
      aria-busy={saving}
      onChange={(e) => onChange(e.target.value)}
      aria-label="Lead status"
      className={`h-8 rounded-crm border px-2 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-crm-ink/10 disabled:cursor-not-allowed disabled:opacity-80 ${meta.tone}`}
    >
      {META_LEAD_STATUSES.map((s) => (
        <option key={s.value} value={s.value} className="bg-white text-crm-ink">
          {s.label}
        </option>
      ))}
    </select>
      {saving && <LoaderCircle className="h-4 w-4 animate-spin text-crm-muted" aria-label="Saving" />}
    </span>
  );
}

function LeadDrawer({
  lead,
  canWrite,
  savingStatus,
  onClose,
  onStatus,
  onSaved,
}: {
  lead: MetaLeadRow;
  canWrite: boolean;
  savingStatus: boolean;
  onClose: () => void;
  onStatus: (v: string) => void;
  onSaved: (u: Partial<MetaLeadRow> & { id: string }) => void;
}) {
  const [notes, setNotes] = useState(lead.crm_notes ?? "");
  const [saving, setSaving] = useState(false);

  useEffect(() => setNotes(lead.crm_notes ?? ""), [lead.id, lead.crm_notes]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const saveNotes = async () => {
    setSaving(true);
    try {
      onSaved(await patchLead(lead.id, { crmNotes: notes.trim() || null }));
      toast.success("Notes saved");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save");
    } finally {
      setSaving(false);
    }
  };

  const utm = metaUtmString(lead);
  const answers = lead.field_data ?? [];

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-crm-ink/40 backdrop-blur-[1px]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside role="dialog" aria-modal="true" aria-labelledby="meta-lead-title" className="crm-scroll h-full w-full max-w-lg overflow-y-auto bg-crm-surface shadow-[0_24px_48px_-12px_rgba(31,27,24,0.35)]">
        <div className="sticky top-0 z-10 flex items-start justify-between border-b border-crm-line bg-crm-surface px-5 py-4">
          <div className="min-w-0">
            <h2 id="meta-lead-title" className="truncate text-xl text-crm-ink">{lead.name || "Unnamed lead"}</h2>
            <div className="mt-1.5 flex flex-wrap items-center gap-2">
              <PlatformBadge platform={lead.platform} organic={lead.is_organic} />
              <span className="text-xs text-crm-muted">{formatDate(lead.meta_created_at)}</span>
            </div>
          </div>
          <button onClick={onClose} className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-crm text-crm-muted hover:bg-crm-cream-deep hover:text-crm-ink" aria-label="Close">
            <X className="h-[18px] w-[18px]" aria-hidden />
          </button>
        </div>

        <div className="space-y-6 p-5">
          <Block title="Contact">
            <Row label="Phone"><PhoneActions phone={lead.phone} /></Row>
            <Row label="Email">{lead.email || "—"}</Row>
            <Row label="City">{[lead.city, lead.state, lead.pin_code].filter(Boolean).join(", ") || "—"}</Row>
          </Block>

          <Block title={`Lead information (${answers.length})`}>
            {answers.length === 0 ? (
              <p className="text-sm text-crm-muted">No answers stored.</p>
            ) : (
              answers.map((a) => (
                <Row key={a.name} label={questionLabel(a.name)}>
                  {(a.values ?? [])
                    // Choice answers come as slugs ("weight_loss"); typed contact details stay as entered.
                    .map((v) => (/mail|phone|whatsapp|name/.test(a.name) ? String(v) : String(v).replace(/_/g, " ")))
                    .join(", ") || "—"}
                </Row>
              ))
            )}
          </Block>

          <Block title="Follow-up">
            <Row label="Status"><StatusSelect value={lead.crm_status} disabled={!canWrite} saving={savingStatus} onChange={onStatus} /></Row>
            <div>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                disabled={!canWrite}
                rows={3}
                maxLength={4000}
                placeholder="Call notes, callback time, what they asked…"
                className="block w-full rounded-crm border border-crm-line bg-crm-surface px-3 py-2 text-sm text-crm-ink placeholder:text-crm-muted/70 focus:border-crm-ink focus:outline-none focus:ring-2 focus:ring-crm-ink/10 disabled:opacity-70"
              />
              <div className="mt-2 flex items-center justify-between">
                <span className="text-[11px] text-crm-muted">
                  {lead.crm_updated_at ? `Updated ${formatDate(lead.crm_updated_at)}${lead.crm_updated_by ? ` by ${lead.crm_updated_by}` : ""}` : ""}
                </span>
                {canWrite && (
                  <button
                    onClick={saveNotes}
                    disabled={saving || notes === (lead.crm_notes ?? "")}
                    className="inline-flex h-9 items-center gap-2 rounded-crm bg-crm-red px-3.5 text-xs font-semibold text-white transition-colors hover:bg-crm-red-hover disabled:opacity-50"
                  >
                    {saving && <LoaderCircle className="h-3.5 w-3.5 animate-spin" aria-hidden />}
                    Save notes
                  </button>
                )}
              </div>
            </div>
          </Block>

          <Block title="Ad &amp; UTM">
            <Row label="Campaign">{lead.campaign_name || (lead.is_organic ? "Organic (not from an ad)" : "—")}</Row>
            <Row label="Ad set">{lead.adset_name || "—"}</Row>
            <Row label="Ad">{lead.ad_name || "—"}</Row>
            <Row label="Form">{lead.form_name || "—"}</Row>
            {utm && (
              <div className="flex items-start gap-2 rounded-crm border border-crm-line bg-crm-cream p-3">
                <p className="min-w-0 flex-1 break-all font-mono text-[11px] text-crm-ink">{utm}</p>
                <button onClick={() => copyText(utm, "UTMs copied")} className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-crm border border-crm-line bg-crm-surface text-crm-ink-soft hover:border-crm-ink hover:text-crm-ink" aria-label="Copy UTMs">
                  <Copy className="h-3.5 w-3.5" aria-hidden />
                </button>
              </div>
            )}
          </Block>

          <p className="font-mono text-[10px] text-crm-muted">
            Meta lead ID {lead.leadgen_id} · via {lead.received_via}
          </p>
        </div>
      </aside>
    </div>
  );
}

function Block({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section>
      <h3 className="mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] text-crm-muted">{title.replace("&amp;", "&")}</h3>
      <div className="space-y-2.5">{children}</div>
    </section>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[120px_1fr] gap-3 text-sm">
      <span className="text-crm-muted">{label}</span>
      <span className="min-w-0 break-words text-crm-ink">{children}</span>
    </div>
  );
}
