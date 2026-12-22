"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, CalendarClock, Check, History, Inbox, Phone, RefreshCw, Search, X } from "lucide-react";
import { toast } from "sonner";
import { useDebounce } from "@/hooks/use-debounce";
import { useCrmAccess } from "@/hooks/crm/use-crm-access";
import { askFollowup } from "@/components/crm/followup-dialog";
import { withBlockingLoader } from "@/components/crm/blocking-loader";
import { LoadingBar, TableRowsSkeleton } from "@/components/crm/skeletons";
import { DEFAULT_PAGE_SIZE, TablePagination } from "@/components/crm/table-pagination";
import { prettyRoleLabel } from "@/lib/crm/permissions";
import {
  FOLLOWUPS_QUERY_KEY,
  FOLLOWUP_ACTION_LABELS,
  addDays,
  canEditFollowups,
  formatDay,
  formatTime,
  istToday,
  type FollowupAuditRow,
  type FollowupRow,
  type FollowupsResponse,
} from "@/lib/crm/followups";

type View = "today" | "overdue" | "upcoming" | "custom";

const selectClass =
  "h-10 rounded-crm border border-crm-line bg-crm-surface px-3 text-sm text-crm-ink focus:border-crm-ink focus:outline-none focus:ring-2 focus:ring-crm-ink/10";
const actionClass =
  "inline-flex h-8 items-center gap-1.5 rounded-crm border border-crm-line bg-crm-surface px-2.5 text-xs font-medium text-crm-ink transition-colors hover:border-crm-ink";

function rangeFor(view: View, from: string, to: string): { from: string; to: string } {
  const today = istToday();
  if (view === "today") return { from: today, to: today };
  if (view === "overdue") return { from: "", to: addDays(today, -1) };
  if (view === "upcoming") return { from: addDays(today, 1), to: "" };
  return { from, to };
}

/** The lead page is addressed by email, or phone_XXXXXXXXXX when there is none. */
function leadHref(r: FollowupRow): string | null {
  const key = r.lead_email?.toLowerCase() || (r.lead_phone ? `phone_${r.lead_phone}` : "");
  return key ? `/crm/leads/${encodeURIComponent(key)}` : null;
}

function when(day: string | null, time: string | null): string {
  return day ? [formatDay(day, false), formatTime(time)].filter(Boolean).join(", ") : "—";
}

async function patchFollowup(id: string, body: Record<string, unknown>) {
  const res = await fetch(`/api/crm/followups/${id}`, {
    method: "PATCH",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.success) throw new Error(json.error || "Could not save");
}

export default function FollowupsPage() {
  const { access, canView } = useCrmAccess();
  const canEdit = Boolean(access && canEditFollowups(access));
  const queryClient = useQueryClient();

  // ?view=overdue comes from the dashboard reminder. CRM pages only render in the browser.
  const [view, setView] = useState<View>(() =>
    typeof window !== "undefined" && new URLSearchParams(window.location.search).get("view") === "overdue" ? "overdue" : "today"
  );
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [status, setStatus] = useState("open");
  const [by, setBy] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE);
  const [historyOf, setHistoryOf] = useState<FollowupRow | null>(null);
  const debouncedSearch = useDebounce(search, 300);

  const pickView = (v: View) => {
    setView(v);
    setStatus("open");
    setFrom("");
    setTo("");
    setPage(1);
  };
  const range = rangeFor(view, from, to);

  const { data, isLoading, isFetching, isError, refetch } = useQuery<FollowupsResponse>({
    queryKey: [...FOLLOWUPS_QUERY_KEY, "list", range.from, range.to, status, by, debouncedSearch, page, pageSize],
    queryFn: async () => {
      const qs = new URLSearchParams({ page: String(page), pageSize: String(pageSize), status });
      if (range.from) qs.set("from", range.from);
      if (range.to) qs.set("to", range.to);
      if (by) qs.set("by", by);
      if (debouncedSearch) qs.set("search", debouncedSearch);
      const res = await fetch(`/api/crm/followups?${qs}`, { credentials: "include", cache: "no-store" });
      return res.json();
    },
    placeholderData: keepPreviousData,
    staleTime: 30_000,
    refetchInterval: 5 * 60_000,
  });

  const rows = data?.rows ?? [];
  const total = data?.total ?? 0;
  const seesAll = Boolean(data?.seesAll);
  const today = istToday();
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  // Closing the last row of the last page: step back instead of showing an empty page.
  if (data?.success && !isFetching && page > totalPages) setPage(totalPages);

  const save = async (id: string, body: Record<string, unknown>, done: string) => {
    try {
      await withBlockingLoader(patchFollowup(id, body), "Saving followup…");
      toast.success(done);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Could not save");
    }
    void queryClient.invalidateQueries({ queryKey: FOLLOWUPS_QUERY_KEY });
  };

  const reschedule = async (r: FollowupRow) => {
    const next = await askFollowup({
      mode: "reschedule",
      leadName: r.lead_name || r.lead_phone,
      initial: { dueDate: r.due_date, dueTime: r.due_time },
    });
    if (!next) return;
    await save(
      r.id,
      { action: "reschedule", dueDate: next.dueDate, dueTime: next.dueTime, reason: next.note },
      `Followup moved to ${formatDay(next.dueDate)}`
    );
  };

  const tabs: { key: View; label: string; count?: number }[] = [
    { key: "today", label: "Today", count: data?.counts?.today },
    { key: "overdue", label: "Overdue", count: data?.counts?.overdue },
    { key: "upcoming", label: "Upcoming", count: data?.counts?.upcoming },
  ];
  const headers = ["Followup on", "Lead", "Contact", "Note", ...(seesAll ? ["Created by"] : []), "Status", "Actions"];
  const emptyText =
    view === "today" ? "No followups for today" : view === "overdue" ? "Nothing overdue" : view === "upcoming" ? "No upcoming followups" : "No followups match these filters";

  return (
    <section className="overflow-hidden rounded-crm border border-crm-line bg-crm-surface shadow-[0_1px_2px_rgba(31,27,24,0.04)]">
      <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-end sm:justify-between sm:p-6">
        <div>
          <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-crm-red-deep">
            <CalendarClock className="h-3.5 w-3.5" aria-hidden />
            {seesAll ? "Everyone's reminders" : "Your reminders"}
          </p>
          <h1 className="mt-1.5 text-2xl text-crm-ink sm:text-[1.75rem]">Followup Reminders</h1>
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

      <div className="flex flex-col gap-3 border-t border-crm-line bg-crm-cream/50 px-5 py-4 sm:px-6 lg:flex-row lg:flex-wrap lg:items-center">
        <div className="flex gap-2" role="group" aria-label="Which followups">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              aria-pressed={view === t.key}
              onClick={() => pickView(t.key)}
              className={`inline-flex h-10 items-center gap-2 rounded-crm border px-3 text-sm font-medium transition-colors ${
                view === t.key ? "border-crm-ink bg-crm-solid text-white" : "border-crm-line bg-crm-surface text-crm-ink-soft hover:border-crm-ink"
              }`}
            >
              {t.label}
              {t.count !== undefined && (
                <span className={`text-xs font-semibold tabular-nums ${t.key === "overdue" && t.count > 0 && view !== t.key ? "text-crm-red" : "opacity-75"}`}>
                  {t.count}
                </span>
              )}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-2">
          <input
            type="date"
            value={range.from}
            max={range.to || undefined}
            onChange={(e) => { setTo(range.to); setFrom(e.target.value); setView("custom"); setPage(1); }}
            className={`${selectClass} min-w-0`}
            aria-label="From date"
          />
          <span className="text-xs text-crm-muted">to</span>
          <input
            type="date"
            value={range.to}
            min={range.from || undefined}
            onChange={(e) => { setFrom(range.from); setTo(e.target.value); setView("custom"); setPage(1); }}
            className={`${selectClass} min-w-0`}
            aria-label="To date"
          />
        </div>
        <select value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }} className={selectClass} aria-label="Followup status">
          <option value="open">Pending</option>
          <option value="done">Done</option>
          <option value="all">All</option>
        </select>
        {seesAll && (
          <select value={by} onChange={(e) => { setBy(e.target.value); setPage(1); }} className={`${selectClass} lg:max-w-[220px]`} aria-label="Created by">
            <option value="">Everyone</option>
            {(data?.creators ?? []).map((c) => (
              <option key={c.email} value={c.email}>{c.name || c.email}</option>
            ))}
          </select>
        )}
        <div className="relative w-full lg:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-crm-muted" aria-hidden />
          <input
            type="search"
            value={search}
            onChange={(e) => { setSearch(e.target.value); setPage(1); }}
            placeholder="Lead ID, name, phone, email"
            aria-label="Search followups"
            className={`${selectClass} w-full pl-9`}
          />
        </div>
      </div>

      {(isError || (data && !data.success)) && (
        <div role="alert" className="mx-5 my-4 flex items-start gap-3 rounded-crm border border-crm-red/30 bg-crm-red-soft p-3 sm:mx-6">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-crm-red-deep" aria-hidden />
          <p className="text-sm text-crm-red-deep">{data?.error || "Could not load followups."}</p>
        </div>
      )}

      <div className="border-t border-crm-line">
        <LoadingBar active={isFetching && !isLoading} label="Loading followups" />
      </div>
      <div className="crm-scroll overflow-x-auto" aria-busy={isFetching}>
        <table className="min-w-full border-collapse text-sm">
          <thead>
            <tr className="bg-crm-cream">
              {headers.map((h) => (
                <th key={h} scope="col" className="whitespace-nowrap border-b border-b-crm-line px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-crm-muted">
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-crm-line">
            {isLoading ? (
              <TableRowsSkeleton rows={6} columns={headers.length} />
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={headers.length} className="px-4 py-16 text-center">
                  <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-crm bg-crm-cream-deep text-crm-ink-soft">
                    <Inbox className="h-5 w-5" aria-hidden />
                  </span>
                  <p className="crm-display mt-4 text-lg text-crm-ink">{emptyText}</p>
                  <p className="mt-1 text-sm text-crm-muted">Mark a lead as Followup pending, Hot prospect or Future prospect and pick a day to add one.</p>
                </td>
              </tr>
            ) : (
              rows.map((r) => {
                const overdue = r.status === "open" && r.due_date < today;
                const href = canView("dashboard") ? leadHref(r) : null;
                const name = r.lead_name || r.lead_email || r.lead_phone || "Unnamed lead";
                return (
                    <tr key={r.id} className="align-top transition-colors hover:bg-crm-cream/40">
                      <td className="whitespace-nowrap px-4 py-3">
                        <p className={`text-sm font-semibold ${overdue ? "text-crm-red" : "text-crm-ink"}`}>{formatDay(r.due_date)}</p>
                        <p className="text-xs text-crm-muted">
                          {[formatTime(r.due_time), overdue ? "Overdue" : ""].filter(Boolean).join(" · ") || "Any time"}
                        </p>
                      </td>
                      <td className="px-4 py-3">
                        {href ? (
                          <Link href={href} className="font-semibold text-crm-ink hover:text-crm-red hover:underline">{name}</Link>
                        ) : (
                          <p className="text-sm font-semibold text-crm-ink">{name}</p>
                        )}
                        {r.lead_code && <p className="whitespace-nowrap font-mono text-[11px] text-crm-muted">{r.lead_code}</p>}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-crm-ink-soft">
                        {r.lead_phone ? (
                          <a href={`tel:+91${r.lead_phone}`} className="inline-flex items-center gap-1.5 hover:text-crm-ink hover:underline">
                            <Phone className="h-3.5 w-3.5" aria-hidden />
                            {r.lead_phone}
                          </a>
                        ) : (
                          r.lead_email || "—"
                        )}
                      </td>
                      <td className="min-w-[160px] max-w-[280px] px-4 py-3 text-crm-ink-soft">
                        {r.note ? <span className="whitespace-pre-wrap break-words">{r.note}</span> : "—"}
                      </td>
                      {seesAll && (
                        <td className="px-4 py-3">
                          <p className="text-sm text-crm-ink">{r.created_by_name || r.created_by_email || "—"}</p>
                          {r.created_by_role && <p className="text-xs text-crm-muted">{prettyRoleLabel(r.created_by_role)}</p>}
                        </td>
                      )}
                      <td className="whitespace-nowrap px-4 py-3">
                        <span
                          className={`inline-flex rounded-crm border px-2 py-0.5 text-[11px] font-semibold ${
                            r.status === "done"
                              ? "border-green-200 bg-green-100 text-green-800"
                              : r.status === "cancelled"
                                ? "border-crm-line bg-crm-cream-deep text-crm-ink-soft"
                                : "border-amber-300 bg-amber-200 text-amber-950"
                          }`}
                        >
                          {r.status === "done" ? "Done" : r.status === "cancelled" ? "Cancelled" : "Pending"}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          {canEdit && r.status === "open" && (
                            <>
                              <button type="button" onClick={() => reschedule(r)} className={actionClass}>
                                <CalendarClock className="h-3.5 w-3.5" aria-hidden />
                                Reschedule
                              </button>
                              <button type="button" onClick={() => save(r.id, { action: "complete" }, "Followup marked done")} className={actionClass}>
                                <Check className="h-3.5 w-3.5" aria-hidden />
                                Done
                              </button>
                            </>
                          )}
                          <button type="button" aria-haspopup="dialog" onClick={() => setHistoryOf(r)} className={actionClass}>
                            <History className="h-3.5 w-3.5" aria-hidden />
                            History
                          </button>
                        </div>
                      </td>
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
          onPageChange={(p) => setPage(Math.min(Math.max(1, p), totalPages))}
          onPageSizeChange={(s) => { setPageSize(s); setPage(1); }}
          itemLabel="followups"
        />
      )}

      {historyOf && <HistoryModal followup={historyOf} onClose={() => setHistoryOf(null)} />}
    </section>
  );
}

function HistoryModal({ followup, onClose }: { followup: FollowupRow; onClose: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
      // The close button is the only control, so focus stays on it.
      else if (e.key === "Tab") {
        e.preventDefault();
        closeRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      before?.focus?.();
    };
  }, []);

  const name = followup.lead_name || followup.lead_email || followup.lead_phone || "Unnamed lead";
  return (
    <div
      className="fixed inset-0 z-[60] flex items-end justify-center bg-crm-scrim/50 backdrop-blur-[1px] sm:items-center sm:p-4"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="followup-history-title"
        className="flex max-h-[85vh] w-full max-w-lg flex-col overflow-hidden rounded-t-crm border border-crm-line bg-crm-surface shadow-2xl sm:rounded-crm"
      >
        <div className="flex items-start justify-between gap-3 border-b border-crm-line p-5">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-crm bg-crm-red-soft text-crm-red-deep">
              <History className="h-5 w-5" aria-hidden />
            </span>
            <div className="min-w-0">
              <h3 id="followup-history-title" className="text-base font-bold text-crm-ink">Followup history</h3>
              <p className="truncate text-xs text-crm-muted">{[name, followup.lead_code].filter(Boolean).join(" · ")}</p>
            </div>
          </div>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-crm text-crm-muted hover:bg-crm-cream-deep hover:text-crm-ink"
            aria-label="Close"
          >
            <X className="h-[18px] w-[18px]" aria-hidden />
          </button>
        </div>
        <div className="crm-scroll min-h-0 flex-1 overflow-y-auto p-5">
          <HistoryList id={followup.id} />
        </div>
      </div>
    </div>
  );
}

function HistoryList({ id }: { id: string }) {
  const { data, isLoading } = useQuery<{ success: boolean; history?: FollowupAuditRow[]; error?: string }>({
    queryKey: [...FOLLOWUPS_QUERY_KEY, "history", id],
    queryFn: async () => (await fetch(`/api/crm/followups/${id}`, { credentials: "include", cache: "no-store" })).json(),
    staleTime: 0,
  });
  if (isLoading) return <p className="text-sm text-crm-muted">Loading history…</p>;
  if (!data?.success) return <p className="text-sm text-crm-red-deep">{data?.error || "Could not load the history."}</p>;
  return (
    <ol className="space-y-4">
      {(data.history ?? []).map((h) => (
        <li key={h.id} className="border-l-2 border-crm-line-strong pl-4 text-sm text-crm-ink">
          <span className="font-semibold">{FOLLOWUP_ACTION_LABELS[h.action] ?? h.action}</span>{" "}
          {h.action === "rescheduled"
            ? `from ${when(h.old_due_date, h.old_due_time)} to ${when(h.new_due_date, h.new_due_time)}`
            : h.action === "created"
              ? `for ${when(h.new_due_date, h.new_due_time)}`
              : ""}
          {h.reason && <span className="text-crm-ink-soft"> · {h.reason}</span>}
          <p className="text-xs text-crm-muted">
            {h.changed_by_email || "—"}
            {h.changed_by_role ? ` (${prettyRoleLabel(h.changed_by_role)})` : ""} ·{" "}
            {new Date(h.created_at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}
          </p>
        </li>
      ))}
    </ol>
  );
}
