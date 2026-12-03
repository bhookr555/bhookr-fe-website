"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { keepPreviousData, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertCircle,
  ArrowRight,
  Database,
  History,
  IndianRupee,
  LoaderCircle,
  RefreshCw,
  RotateCcw,
  Save,
  Table2,
  X,
} from "lucide-react";
import { getCurrentRole, type CrmRole } from "@/lib/crm/auth";
import { loadPermissions } from "@/lib/crm/permissions";
import { TablePagination, DEFAULT_PAGE_SIZE } from "@/components/crm/table-pagination";
import { DIET_TYPES, FOOD_PREFERENCES } from "@/constants/subscription";
import {
  PRICE_DURATIONS,
  PRICE_FIELDS,
  dietLabel,
  durationLabel,
  foodLabel,
  formatRupees,
  priceFieldLabel,
  validatePriceInput,
  type DietPriceAuditRow,
  type DietPriceRow,
  type PriceDuration,
  type PriceField,
} from "@/lib/pricing/diet-pricing";

import { TableRowsSkeleton } from "@/components/crm/skeletons";
// ── Types & helpers ───────────────────────────────────────────────────────────

interface PricesResponse {
  success: boolean;
  rows?: DietPriceRow[];
  canEdit?: boolean;
  error?: string;
  setupRequired?: boolean;
}

interface AuditResponse {
  success: boolean;
  rows?: DietPriceAuditRow[];
  total?: number;
  error?: string;
  setupRequired?: boolean;
}

const PRICES_KEY = ["crm", "diet-prices"] as const;
const AUDIT_KEY = ["crm", "diet-price-audit"] as const;

/** Sheet columns: 4 price fields for each duration. */
const COLUMNS: { duration: PriceDuration; field: PriceField }[] = PRICE_DURATIONS.flatMap((d) =>
  PRICE_FIELDS.map((f) => ({ duration: d.value, field: f.key }))
);
const FIELDS_PER_DURATION = PRICE_FIELDS.length;

/** Sheet rows: every diet × food preference, in the order the subscribe page shows them. */
const SHEET_ROWS: { diet: string; food: string; firstOfDiet: boolean }[] = DIET_TYPES.flatMap((d) =>
  FOOD_PREFERENCES.map((f, i) => ({ diet: d.value, food: f.value, firstOfDiet: i === 0 }))
);

const groupKey = (duration: string, diet: string, food: string) => `${duration}|${diet}|${food}`;
const cellKey = (r: number, c: number) => `${r}:${c}`;
const digitsOnly = (v: string) => v.replace(/[^\d]/g, "");
const withCommas = (v: string) => (v === "" ? "" : Number(v).toLocaleString("en-IN"));

function formatDate(iso: string): string {
  return new Date(iso).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function actorText(email: string | null | undefined, role: string | null | undefined): string {
  if (email === "system") return "System (initial import)";
  if (email && role) return `${email} (${role})`;
  return email || role || "Unknown";
}

const ACTION_TONE: Record<DietPriceAuditRow["action"], string> = {
  create: "border-crm-line bg-crm-cream text-crm-ink",
  update: "border-crm-ink/20 bg-crm-ink text-white",
  delete: "border-crm-red/30 bg-crm-red-soft text-crm-red-deep",
};
const ACTION_LABEL: Record<DietPriceAuditRow["action"], string> = {
  create: "Added",
  update: "Edited",
  delete: "Removed",
};

type GroupOp =
  | { kind: "create"; duration: PriceDuration; diet: string; food: string; values: Record<PriceField, string> }
  | { kind: "update"; duration: PriceDuration; diet: string; food: string; row: DietPriceRow; values: Record<PriceField, string>; changed: PriceField[] }
  | { kind: "remove"; duration: PriceDuration; diet: string; food: string; row: DietPriceRow };

// ── Page ──────────────────────────────────────────────────────────────────────

export default function PricingPage() {
  const role = useMemo<CrmRole | null>(() => (typeof window === "undefined" ? null : getCurrentRole()), []);
  const accessLevel = useMemo(() => {
    if (!role || typeof window === "undefined") return "none";
    return loadPermissions()[role]?.pricing ?? "none";
  }, [role]);

  const [tab, setTab] = useState<"sheet" | "history">("sheet");

  if (accessLevel === "none") {
    return (
      <div className="flex min-h-[320px] flex-col items-center justify-center rounded-crm border border-crm-line bg-crm-surface p-8 text-center">
        <span className="flex h-12 w-12 items-center justify-center rounded-crm bg-crm-cream-deep text-crm-ink-soft">
          <IndianRupee className="h-5 w-5" aria-hidden />
        </span>
        <p className="crm-display mt-4 text-lg text-crm-ink">No access to prices</p>
        <p className="mt-1 text-sm text-crm-muted">Ask an admin to enable this module for your role in Settings.</p>
      </div>
    );
  }

  return (
    <section className="overflow-hidden rounded-crm border border-crm-line bg-crm-surface shadow-[0_1px_2px_rgba(31,27,24,0.04)]">
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2 px-5 pt-4 sm:px-6">
        <h1 className="inline-flex items-center gap-2 pb-2.5 text-xl text-crm-ink">
          <IndianRupee className="h-5 w-5 text-crm-red" aria-hidden />
          Diet prices
        </h1>
        <div className="flex gap-1" role="tablist">
          {(
            [
              { key: "sheet", label: "Price sheet", icon: Table2 },
              { key: "history", label: "Change history", icon: History },
            ] as const
          ).map(({ key, label, icon: Icon }) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              onClick={() => setTab(key)}
              className={`inline-flex h-10 items-center gap-1.5 border-b-2 px-3 text-sm font-medium transition-colors ${
                tab === key ? "border-crm-red text-crm-ink" : "border-transparent text-crm-muted hover:text-crm-ink"
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden />
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* The sheet stays mounted so unsaved edits survive a look at the history. */}
      <div hidden={tab !== "sheet"}>
        <PriceSheet />
      </div>
      {tab === "history" && <HistoryTab />}
    </section>
  );
}

// ── Price sheet ───────────────────────────────────────────────────────────────

function PriceSheet() {
  const queryClient = useQueryClient();
  const { data, isLoading, isFetching, refetch } = useQuery<PricesResponse>({
    queryKey: PRICES_KEY,
    queryFn: async () => {
      const res = await fetch("/api/crm/pricing", { credentials: "include", cache: "no-store" });
      return res.json();
    },
  });
  const canEdit = Boolean(data?.canEdit);

  const rowByGroup = useMemo(() => {
    const m = new Map<string, DietPriceRow>();
    for (const r of data?.rows ?? []) m.set(groupKey(r.duration, r.diet_type, r.food_preference), r);
    return m;
  }, [data]);

  // Only edited cells live here, keyed "row:col". Everything else shows the saved value.
  const [draft, setDraft] = useState<Record<string, string>>({});
  // Excel-style: one cell is "selected" (focused); a cell is only typed into after a
  // double-click / double-tap, F2, or typing a number on the selected cell.
  const [editing, setEditing] = useState<{ key: string; before: string } | null>(null);
  const refocusing = useRef(false);
  const [saving, setSaving] = useState(false);
  const [confirmOps, setConfirmOps] = useState<GroupOp[] | null>(null);
  const inputs = useRef(new Map<string, HTMLInputElement>());

  const savedValue = useCallback(
    (r: number, c: number): string => {
      const row = SHEET_ROWS[r];
      const col = COLUMNS[c];
      if (!row || !col) return "";
      const saved = rowByGroup.get(groupKey(col.duration, row.diet, row.food));
      return saved ? String(saved[col.field]) : "";
    },
    [rowByGroup]
  );
  const cellValue = (r: number, c: number) => draft[cellKey(r, c)] ?? savedValue(r, c);

  const setCells = useCallback(
    (updates: { r: number; c: number; value: string }[]) => {
      setDraft((prev) => {
        const next = { ...prev };
        for (const { r, c, value } of updates) {
          const k = cellKey(r, c);
          if (value === savedValue(r, c)) delete next[k];
          else next[k] = value;
        }
        return next;
      });
    },
    [savedValue]
  );

  // Work out what saving would do, per duration × diet × food group.
  const { ops, cellErrors } = useMemo(() => {
    const ops: GroupOp[] = [];
    const cellErrors = new Map<string, string>();
    SHEET_ROWS.forEach((row, r) => {
      PRICE_DURATIONS.forEach((d, di) => {
        const cols = PRICE_FIELDS.map((_, fi) => di * FIELDS_PER_DURATION + fi);
        if (!cols.some((c) => cellKey(r, c) in draft)) return;
        const values = Object.fromEntries(
          PRICE_FIELDS.map((f, fi) => [f.key, (draft[cellKey(r, cols[fi]!)] ?? savedValue(r, cols[fi]!)).trim()])
        ) as Record<PriceField, string>;
        const saved = rowByGroup.get(groupKey(d.value, row.diet, row.food));
        const allEmpty = PRICE_FIELDS.every((f) => values[f.key] === "");

        if (saved && allEmpty) {
          ops.push({ kind: "remove", duration: d.value, diet: row.diet, food: row.food, row: saved });
          return;
        }
        if (!saved && allEmpty) return;

        const v = validatePriceInput({
          duration: d.value,
          dietType: row.diet,
          foodPreference: row.food,
          breakfast: values.breakfast,
          lunch: values.lunch,
          dinner: values.dinner,
          threeMeal: values.three_meal,
        });
        PRICE_FIELDS.forEach((f, fi) => {
          const msg = v.errors[f.key];
          if (msg) cellErrors.set(cellKey(r, cols[fi]!), values[f.key] === "" ? "Required. Fill all 4 prices, or clear all 4 to remove." : msg);
        });
        if (!v.values) return;
        if (saved) {
          const changed = PRICE_FIELDS.filter((f) => String(saved[f.key]) !== values[f.key]).map((f) => f.key);
          if (changed.length > 0) ops.push({ kind: "update", duration: d.value, diet: row.diet, food: row.food, row: saved, values, changed });
        } else {
          ops.push({ kind: "create", duration: d.value, diet: row.diet, food: row.food, values });
        }
      });
    });
    return { ops, cellErrors };
  }, [draft, rowByGroup, savedValue]);

  const changedCells = Object.keys(draft).length;
  const dirty = changedCells > 0;
  const counts = {
    update: ops.filter((o) => o.kind === "update").length,
    create: ops.filter((o) => o.kind === "create").length,
    remove: ops.filter((o) => o.kind === "remove").length,
  };

  // Warn before leaving the page with unsaved edits.
  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  const focusCell = (r: number, c: number) => {
    const rr = Math.min(Math.max(0, r), SHEET_ROWS.length - 1);
    const cc = Math.min(Math.max(0, c), COLUMNS.length - 1);
    const el = inputs.current.get(cellKey(rr, cc));
    if (el) {
      setEditing(null);
      el.focus();
    }
  };

  const startEditing = (r: number, c: number, el: HTMLInputElement, replaceWith?: string) => {
    if (!canEdit || saving) return;
    const k = cellKey(r, c);
    setEditing({ key: k, before: cellValue(r, c) });
    if (replaceWith !== undefined) setCells([{ r, c, value: replaceWith }]);
    // Phones only open the keyboard when an editable field is focused inside the tap,
    // so make it editable and re-focus it right now (before React re-renders).
    refocusing.current = true;
    el.readOnly = false;
    el.blur();
    el.focus();
    refocusing.current = false;
    // Caret at the end once the input shows the raw (un-formatted) value.
    requestAnimationFrame(() => {
      const end = el.value.length;
      el.setSelectionRange(end, end);
    });
  };

  const onKeyDown = (r: number, c: number) => (e: React.KeyboardEvent<HTMLInputElement>) => {
    const el = e.currentTarget;
    const k = cellKey(r, c);
    const isEditing = editing?.key === k;

    // Moving: Enter / arrows / Tab work like Excel. Tab uses the browser's own order.
    if (e.key === "Enter") {
      e.preventDefault();
      focusCell(e.shiftKey ? r - 1 : r + 1, c);
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      focusCell(e.key === "ArrowDown" ? r + 1 : r - 1, c);
      return;
    }
    if (e.key === "Escape") {
      e.preventDefault();
      if (isEditing) {
        setCells([{ r, c, value: editing.before }]); // cancel this edit only
        setEditing(null);
      } else {
        setCells([{ r, c, value: savedValue(r, c) }]); // undo the cell back to its saved price
      }
      return;
    }
    if (isEditing) {
      // In edit mode Left/Right move the caret; at the edges they move to the next cell.
      if (e.key === "ArrowLeft" && el.selectionStart === 0 && el.selectionEnd === 0) {
        e.preventDefault();
        focusCell(r, c - 1);
      } else if (e.key === "ArrowRight" && el.selectionEnd === el.value.length) {
        e.preventDefault();
        focusCell(r, c + 1);
      }
      return;
    }

    // Selected (not editing)
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      e.preventDefault();
      focusCell(r, e.key === "ArrowLeft" ? c - 1 : c + 1);
    } else if (e.key === "F2") {
      e.preventDefault();
      startEditing(r, c, el);
    } else if (/^\d$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
      e.preventDefault();
      startEditing(r, c, el, e.key); // typing a number replaces the value
    } else if ((e.key === "Delete" || e.key === "Backspace") && canEdit && !saving) {
      e.preventDefault();
      setCells([{ r, c, value: "" }]);
    }
  };

  // Paste a block copied from Excel / Google Sheets (tab-separated), starting at this cell.
  const onPaste = (r: number, c: number) => (e: React.ClipboardEvent<HTMLInputElement>) => {
    if (!canEdit) return;
    const text = e.clipboardData.getData("text/plain");
    e.preventDefault();
    const lines = text.replace(/\r/g, "").split("\n");
    while (lines.length > 1 && lines[lines.length - 1] === "") lines.pop();
    const updates: { r: number; c: number; value: string }[] = [];
    lines.forEach((line, i) => {
      line.split("\t").forEach((raw, j) => {
        const rr = r + i;
        const cc = c + j;
        if (rr < SHEET_ROWS.length && cc < COLUMNS.length) updates.push({ r: rr, c: cc, value: digitsOnly(raw) });
      });
    });
    setCells(updates);
    if (updates.length > 1) toast.message(`Pasted ${updates.length} cells`);
  };

  const discard = () => {
    setDraft({});
    toast.message("Changes discarded");
  };

  const requestSave = () => {
    if (cellErrors.size > 0) {
      const first = cellErrors.keys().next().value as string;
      const [r, c] = first.split(":").map(Number);
      focusCell(r!, c!);
      toast.error(`Fix ${cellErrors.size} highlighted cell${cellErrors.size === 1 ? "" : "s"} first`);
      return;
    }
    if (ops.length === 0) {
      setDraft({});
      return;
    }
    // Always review price changes before they go live.
    setConfirmOps(ops);
  };

  const runSave = async (toRun: GroupOp[]) => {
    setConfirmOps(null);
    setSaving(true);
    const failed: string[] = [];
    const doneGroups = new Set<string>();
    for (const op of toRun) {
      try {
        let res: Response;
        if (op.kind === "remove") {
          res = await fetch(`/api/crm/pricing/${op.row.id}`, { method: "DELETE", credentials: "include" });
        } else {
          const body = JSON.stringify({
            duration: op.duration,
            dietType: op.diet,
            foodPreference: op.food,
            breakfast: op.values.breakfast,
            lunch: op.values.lunch,
            dinner: op.values.dinner,
            threeMeal: op.values.three_meal,
          });
          res =
            op.kind === "update"
              ? await fetch(`/api/crm/pricing/${op.row.id}`, { method: "PATCH", credentials: "include", headers: { "Content-Type": "application/json" }, body })
              : await fetch("/api/crm/pricing", { method: "POST", credentials: "include", headers: { "Content-Type": "application/json" }, body });
        }
        const json = await res.json().catch(() => ({}));
        if (!res.ok || !json.success) throw new Error(json.error || `HTTP ${res.status}`);
        doneGroups.add(groupKey(op.duration, op.diet, op.food));
      } catch (err) {
        failed.push(`${dietLabel(op.diet)} · ${foodLabel(op.food)} (${durationLabel(op.duration)}): ${err instanceof Error ? err.message : "failed"}`);
      }
    }

    // Drop the drafts that were saved; keep the failed ones so nothing is lost.
    setDraft((prev) => {
      const next = { ...prev };
      for (const k of Object.keys(next)) {
        const [r, c] = k.split(":").map(Number);
        const row = SHEET_ROWS[r!];
        const col = COLUMNS[c!];
        if (row && col && doneGroups.has(groupKey(col.duration, row.diet, row.food))) delete next[k];
      }
      return next;
    });
    await queryClient.invalidateQueries({ queryKey: PRICES_KEY });
    queryClient.invalidateQueries({ queryKey: AUDIT_KEY });
    setSaving(false);

    if (failed.length === 0) toast.success(`Saved ${toRun.length} price${toRun.length === 1 ? "" : "s"}`);
    else toast.error(`${failed.length} could not be saved. ${failed[0]}`, { duration: 8000 });
  };

  const thBase = "border-b border-r border-white/20 bg-xl-green px-3 text-[11px] font-semibold uppercase tracking-[0.1em] text-white";

  return (
    <>
      <div className="flex flex-col gap-2 border-t border-crm-line px-5 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="min-w-0 text-xs">
          {!canEdit ? (
            <p className="text-crm-ink-soft">View only. Only admins can change prices.</p>
          ) : dirty ? (
            <p className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-crm-ink-soft">
              <span className="inline-flex items-center rounded-[3px] border border-xl-edit-ink/20 bg-xl-edit px-2 py-1 font-semibold text-xl-edit-ink">
                {changedCells} cell{changedCells === 1 ? "" : "s"} changed
              </span>
              {[
                counts.update && `${counts.update} price${counts.update === 1 ? "" : "s"} to update`,
                counts.create && `${counts.create} to add`,
                counts.remove && `${counts.remove} to remove`,
              ]
                .filter(Boolean)
                .join(" · ")}
              {cellErrors.size > 0 && (
                <span className="font-semibold text-crm-red-deep">
                  · {cellErrors.size} to fix
                </span>
              )}
            </p>
          ) : (
            <p className="truncate text-[11px] text-crm-muted">Double-tap any cell to edit the price</p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2 self-start sm:self-auto">
          <button
            onClick={() => refetch()}
            disabled={isFetching || saving}
            title="Reload prices"
            className="inline-flex h-8 items-center gap-2 rounded-crm border border-crm-line bg-crm-surface px-3 text-sm font-medium text-crm-ink transition-colors hover:border-crm-ink disabled:opacity-60"
          >
            <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} aria-hidden />
            Refresh
          </button>
          {canEdit && (
            <>
              <button
                type="button"
                onClick={discard}
                disabled={!dirty || saving}
                className="inline-flex h-8 items-center gap-1.5 rounded-crm border border-crm-line bg-crm-surface px-3 text-sm font-medium text-crm-ink transition-colors hover:border-crm-ink disabled:cursor-not-allowed disabled:opacity-50"
              >
                <RotateCcw className="h-4 w-4" aria-hidden />
                Discard
              </button>
              <button
                type="button"
                onClick={requestSave}
                disabled={!dirty || saving}
                className="inline-flex h-8 items-center gap-1.5 rounded-crm bg-xl-green px-4 text-sm font-semibold text-white transition-colors hover:bg-xl-green-dark disabled:cursor-not-allowed disabled:opacity-50"
              >
                {saving ? <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden /> : <Save className="h-4 w-4" aria-hidden />}
                {saving ? "Saving…" : "Save changes"}
              </button>
            </>
          )}
        </div>
      </div>

      {data?.setupRequired && <SetupBanner />}
      {data && !data.success && !data.setupRequired && <ErrorBanner message={data.error || "Could not load prices."} />}

      <div className="crm-scroll max-h-[68vh] overflow-auto border-t border-xl-green">
        <table className="min-w-full border-separate border-spacing-0 text-[13px]">
          <thead className="sticky top-0 z-20">
            <tr>
              <th rowSpan={2} className={`${thBase} sticky left-0 z-30 w-[200px] min-w-[200px] text-left`}>Diet</th>
              <th rowSpan={2} className={`${thBase} sticky left-[200px] z-30 w-[150px] min-w-[150px] text-left`}>Food preference</th>
              {PRICE_DURATIONS.map((d) => (
                <th key={d.value} colSpan={FIELDS_PER_DURATION} className={`${thBase} h-10 text-center text-[12px] tracking-[0.14em]`}>
                  {d.label}
                </th>
              ))}
            </tr>
            <tr>
              {COLUMNS.map((col, c) => (
                <th
                  key={c}
                  className={`${thBase} h-9 min-w-[104px] bg-xl-green-dark text-center ${c % FIELDS_PER_DURATION === 0 ? "border-l-2 border-l-white/40" : ""}`}
                >
                  {col.field === "three_meal" ? "All 3" : priceFieldLabel(col.field)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {isLoading ? (
              <TableRowsSkeleton rows={12} columns={10} widths={[150, 90, 64, 64, 64, 72, 64, 64, 64, 72]} />
            ) : SHEET_ROWS.map((row, r) => {
              const groupTop = row.firstOfDiet && r > 0 ? "border-t-2 border-t-xl-green/50" : "";
              return (
                <tr key={`${row.diet}-${row.food}`} className="group">
                  <td className={`sticky left-0 z-10 w-[200px] min-w-[200px] border-b border-r border-xl-grid bg-xl-green-light px-3 py-0 text-xl-green-dark transition-colors group-hover:bg-xl-green-hover ${groupTop}`}>
                    {row.firstOfDiet && <span className="text-[13px] font-semibold">{dietLabel(row.diet)}</span>}
                  </td>
                  <td className={`sticky left-[200px] z-10 w-[150px] min-w-[150px] border-b border-r-2 border-xl-grid border-r-xl-green/60 bg-xl-green-light px-3 py-0 text-xs font-medium text-xl-green-dark transition-colors group-hover:bg-xl-green-hover ${groupTop}`}>
                    {foodLabel(row.food)}
                  </td>
                  {COLUMNS.map((col, c) => {
                    const k = cellKey(r, c);
                    const saved = rowByGroup.get(groupKey(col.duration, row.diet, row.food));
                    const value = cellValue(r, c);
                    const isChanged = k in draft;
                    const error = cellErrors.get(k);
                    const isEditing = editing?.key === k;
                    const removing = ops.some((o) => o.kind === "remove" && o.duration === col.duration && o.diet === row.diet && o.food === row.food);
                    const notOffered = !saved && !isChanged && value === "";
                    const tone = error
                      ? "bg-crm-red-soft text-crm-red-deep"
                      : removing
                        ? "bg-crm-red-soft/70"
                        : isChanged
                          ? "bg-xl-edit text-xl-edit-ink font-semibold"
                          : notOffered
                            ? "bg-xl-blank"
                            : col.field === "three_meal"
                              ? "bg-white font-semibold text-crm-ink group-hover:bg-xl-green-light/40"
                              : "bg-white text-crm-ink group-hover:bg-xl-green-light/40";
                    return (
                      <td
                        key={c}
                        className={`relative h-9 border-b border-r border-xl-grid p-0 ${groupTop} ${c % FIELDS_PER_DURATION === 0 ? "border-l-2 border-l-xl-green/50" : ""} ${tone}`}
                        title={error ?? (removing ? "Will be removed when you save" : isChanged ? `Was ${saved ? formatRupees(saved[col.field]) : "not offered"}` : undefined)}
                      >
                        <input
                          ref={(el) => {
                            if (el) inputs.current.set(k, el);
                            else inputs.current.delete(k);
                          }}
                          aria-label={`${dietLabel(row.diet)}, ${foodLabel(row.food)}, ${durationLabel(col.duration)}, ${priceFieldLabel(col.field)}`}
                          aria-invalid={Boolean(error)}
                          inputMode="numeric"
                          readOnly={!canEdit || saving || !isEditing}
                          value={isEditing ? value : withCommas(value)}
                          placeholder={removing ? (saved ? withCommas(String(saved[col.field])) : "") : notOffered ? "—" : ""}
                          onDoubleClick={(e) => startEditing(r, c, e.currentTarget)}
                          onBlur={() => {
                            if (!refocusing.current) setEditing((ed) => (ed?.key === k ? null : ed));
                          }}
                          onChange={(e) => setCells([{ r, c, value: digitsOnly(e.target.value) }])}
                          onKeyDown={onKeyDown(r, c)}
                          onPaste={onPaste(r, c)}
                          className={`xl-cell block h-full w-full px-3 text-center tabular-nums placeholder:text-center placeholder:text-crm-muted/60 focus:relative focus:z-10 ${
                            isEditing ? "cursor-text bg-white shadow-[inset_0_0_0_1px_var(--color-xl-green)]" : "cursor-cell bg-transparent caret-transparent select-none"
                          } ${removing ? "placeholder:line-through" : ""} ${error ? "outline-solid outline-1 -outline-offset-1 outline-crm-red" : ""} ${!canEdit ? "cursor-default" : ""}`}
                        />
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {confirmOps && <ConfirmSaveModal ops={confirmOps} onCancel={() => setConfirmOps(null)} onConfirm={() => runSave(confirmOps)} />}
    </>
  );
}

// ── Review every price change before saving ───────────────────────────────────

function ConfirmSaveModal({ ops, onCancel, onConfirm }: { ops: GroupOp[]; onCancel: () => void; onConfirm: () => void }) {
  const updates = ops.filter((o): o is Extract<GroupOp, { kind: "update" }> => o.kind === "update");
  const creates = ops.filter((o): o is Extract<GroupOp, { kind: "create" }> => o.kind === "create");
  const removals = ops.filter((o): o is Extract<GroupOp, { kind: "remove" }> => o.kind === "remove");
  const fieldCount = updates.reduce((n, o) => n + o.changed.length, 0);
  const confirmRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    confirmRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCancel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onCancel]);

  const summary = [
    updates.length > 0 && `update ${updates.length} price${updates.length === 1 ? "" : "s"} (${fieldCount} field${fieldCount === 1 ? "" : "s"})`,
    creates.length > 0 && `add ${creates.length}`,
    removals.length > 0 && `remove ${removals.length}`,
  ].filter(Boolean) as string[];

  const itemTitle = (o: GroupOp) => (
    <span className="text-sm text-crm-ink">
      <span className="font-semibold">{dietLabel(o.diet)}</span> · {foodLabel(o.food)}{" "}
      <span className="text-crm-muted">({durationLabel(o.duration)})</span>
    </span>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-crm-ink/40 p-0 backdrop-blur-[1px] sm:items-center sm:p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onCancel();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="price-confirm-title"
        className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-t-crm border border-crm-line bg-crm-surface shadow-[0_24px_48px_-12px_rgba(31,27,24,0.35)] sm:rounded-crm"
      >
        <div className="h-1.5 shrink-0 bg-crm-red" aria-hidden />
        <div className="flex shrink-0 items-start justify-between border-b border-crm-line px-5 py-4 sm:px-6">
          <div>
            <h2 id="price-confirm-title" className="text-xl text-crm-ink">
              Confirm price changes
            </h2>
            <p className="mt-0.5 text-xs text-crm-muted">
              This will {summary.join(", ")}. Customers see the new prices within about a minute.
            </p>
          </div>
          <button type="button" onClick={onCancel} className="inline-flex h-9 w-9 shrink-0 items-center justify-center self-center rounded-crm text-crm-muted transition-colors hover:bg-crm-cream-deep hover:text-crm-ink" aria-label="Close">
            <X className="h-[18px] w-[18px]" aria-hidden />
          </button>
        </div>

        <div className="crm-scroll min-h-0 flex-1 space-y-5 overflow-y-auto p-5 sm:p-6">
          {updates.length > 0 && (
            <ConfirmGroup label="Updated" count={updates.length}>
              {updates.map((o) => (
                <li key={o.row.id} className="rounded-crm border border-crm-line px-3 py-2.5">
                  {itemTitle(o)}
                  <ul className="mt-1.5 space-y-1">
                    {o.changed.map((f) => (
                      <li key={f} className="flex flex-wrap items-center gap-1.5 text-xs">
                        <span className="min-w-[84px] text-crm-ink-soft">{priceFieldLabel(f)}</span>
                        <span className="tabular-nums text-crm-muted line-through decoration-crm-muted/60">{formatRupees(o.row[f])}</span>
                        <ArrowRight className="h-3 w-3 text-crm-muted" aria-hidden />
                        <span className="font-semibold tabular-nums text-crm-ink">{formatRupees(Number(o.values[f]))}</span>
                        <PriceDelta from={o.row[f]} to={Number(o.values[f])} />
                      </li>
                    ))}
                  </ul>
                </li>
              ))}
            </ConfirmGroup>
          )}

          {creates.length > 0 && (
            <ConfirmGroup label="Added (now offered to customers)" count={creates.length}>
              {creates.map((o) => (
                <li key={groupKey(o.duration, o.diet, o.food)} className="rounded-crm border border-crm-line px-3 py-2.5">
                  {itemTitle(o)}
                  <div className="mt-1.5 grid grid-cols-2 gap-x-4 gap-y-1 text-xs sm:grid-cols-4">
                    {PRICE_FIELDS.map((f) => (
                      <span key={f.key} className="flex justify-between gap-2 sm:block">
                        <span className="text-crm-muted">{f.key === "three_meal" ? "All 3" : f.label}</span>{" "}
                        <span className="font-semibold tabular-nums text-crm-ink">{formatRupees(Number(o.values[f.key]))}</span>
                      </span>
                    ))}
                  </div>
                </li>
              ))}
            </ConfirmGroup>
          )}

          {removals.length > 0 && (
            <ConfirmGroup label="Removed (no longer offered)" count={removals.length} danger>
              {removals.map((o) => (
                <li key={o.row.id} className="flex items-center justify-between gap-3 rounded-crm border border-crm-red/30 bg-crm-red-soft/60 px-3 py-2.5">
                  {itemTitle(o)}
                  <span className="text-xs tabular-nums text-crm-muted line-through">All 3 {formatRupees(o.row.three_meal)}</span>
                </li>
              ))}
            </ConfirmGroup>
          )}

          <p className="text-xs text-crm-muted">
            Existing subscriptions keep the price they paid. Every change is saved to Change history with your name.
          </p>
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-crm-line bg-crm-cream/50 px-5 py-3.5 sm:px-6">
          <button type="button" onClick={onCancel} className="inline-flex h-10 items-center rounded-crm border border-crm-line bg-crm-surface px-4 text-sm font-medium text-crm-ink transition-colors hover:border-crm-ink">
            Go back
          </button>
          <button
            ref={confirmRef}
            type="button"
            onClick={onConfirm}
            className="inline-flex h-10 items-center gap-2 rounded-crm bg-crm-red px-4 text-sm font-semibold text-white transition-colors hover:bg-crm-red-hover"
          >
            <Save className="h-4 w-4" aria-hidden />
            Confirm and save
          </button>
        </div>
      </div>
    </div>
  );
}

function ConfirmGroup({ label, count, danger = false, children }: { label: string; count: number; danger?: boolean; children: React.ReactNode }) {
  return (
    <section>
      <h3 className={`mb-2 text-[11px] font-semibold uppercase tracking-[0.12em] ${danger ? "text-crm-red-deep" : "text-crm-muted"}`}>
        {label} · {count}
      </h3>
      <ul className="space-y-2">{children}</ul>
    </section>
  );
}

function PriceDelta({ from, to }: { from: number; to: number }) {
  const diff = to - from;
  if (diff === 0 || !from) return null;
  const pct = Math.round((diff / from) * 1000) / 10;
  return (
    <span className={`rounded-[3px] px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${diff > 0 ? "bg-crm-ink text-white" : "bg-crm-red-soft text-crm-red-deep"}`}>
      {diff > 0 ? "+" : "−"}
      {formatRupees(Math.abs(diff))} ({diff > 0 ? "+" : "−"}
      {Math.abs(pct)}%)
    </span>
  );
}

// ── History tab (server-side pagination) ──────────────────────────────────────

function HistoryTab() {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState<number>(DEFAULT_PAGE_SIZE);
  const [action, setAction] = useState<string>("all");

  const { data, isLoading, isFetching, refetch } = useQuery<AuditResponse>({
    queryKey: [...AUDIT_KEY, page, pageSize, action],
    queryFn: async () => {
      const qs = new URLSearchParams({ page: String(page), pageSize: String(pageSize) });
      if (action !== "all") qs.set("action", action);
      const res = await fetch(`/api/crm/pricing/audit?${qs}`, { credentials: "include", cache: "no-store" });
      return res.json();
    },
    placeholderData: keepPreviousData,
  });

  const rows = data?.rows ?? [];
  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));

  return (
    <>
      <div className="flex flex-col gap-3 border-t border-crm-line px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={action}
            onChange={(e) => {
              setAction(e.target.value);
              setPage(1);
            }}
            className="h-9 rounded-crm border border-crm-line bg-crm-surface px-3 text-sm text-crm-ink focus:border-crm-ink focus:outline-none focus:ring-2 focus:ring-crm-ink/10"
            aria-label="Filter by change type"
          >
            <option value="all">All changes</option>
            <option value="update">Edited</option>
            <option value="create">Added</option>
            <option value="delete">Removed</option>
          </select>
        </div>
        <button
          onClick={() => refetch()}
          disabled={isFetching}
          className="inline-flex h-9 items-center gap-2 self-start rounded-crm border border-crm-line bg-crm-surface px-3 text-sm font-medium text-crm-ink transition-colors hover:border-crm-ink disabled:opacity-60 sm:self-auto"
        >
          <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} aria-hidden />
          Refresh
        </button>
      </div>

      {data?.setupRequired && <SetupBanner />}
      {data && !data.success && !data.setupRequired && <ErrorBanner message={data.error || "Could not load history."} />}

      <div className="crm-scroll overflow-x-auto border-t border-crm-line">
        <table className="min-w-full border-collapse text-sm">
          <thead>
            <tr className="bg-crm-cream">
              {["When", "Who", "Change", "Price", "What changed"].map((h, i, arr) => (
                <th
                  key={h}
                  scope="col"
                  className={`whitespace-nowrap border-b border-r border-b-crm-line border-r-crm-line/50 px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-crm-muted ${
                    i === arr.length - 1 ? "border-r-0" : ""
                  }`}
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-crm-line">
            {isLoading ? (
              <TableRowsSkeleton rows={6} columns={5} widths={[130, 170, 60, 140, 240]} />
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-16 text-center">
                  <p className="crm-display text-lg text-crm-ink">No changes recorded</p>
                  <p className="mt-1 text-sm text-crm-muted">Every add, edit and removal of a price will appear here.</p>
                </td>
              </tr>
            ) : (
              rows.map((a) => (
                <tr key={a.id} className="align-top transition-colors hover:bg-crm-cream/70">
                  <Cell className="text-xs tabular-nums text-crm-ink-soft">{formatDate(a.created_at)}</Cell>
                  <Cell className="text-xs">
                    <span className="block max-w-[220px] truncate text-crm-ink" title={actorText(a.actor_email, a.actor_role)}>
                      {actorText(a.actor_email, a.actor_role)}
                    </span>
                  </Cell>
                  <Cell>
                    <span className={`inline-flex rounded-crm border px-2 py-1 text-[11px] font-semibold ${ACTION_TONE[a.action]}`}>
                      {ACTION_LABEL[a.action]}
                    </span>
                  </Cell>
                  <Cell className="text-xs">
                    <div className="font-semibold text-crm-ink">{dietLabel(a.diet_type)}</div>
                    <div className="mt-0.5 text-crm-muted">
                      {foodLabel(a.food_preference)} · {durationLabel(a.duration)}
                    </div>
                  </Cell>
                  <Cell last className="whitespace-normal">
                    <ul className="space-y-1 text-xs">
                      {(a.changes ?? []).map((c) => (
                        <li key={c.field} className="flex flex-wrap items-center gap-1.5">
                          <span className="min-w-[84px] font-medium text-crm-ink-soft">{priceFieldLabel(c.field)}</span>
                          <span className={`tabular-nums ${c.from === null ? "text-crm-muted" : "text-crm-ink-soft line-through decoration-crm-muted/60"}`}>
                            {formatRupees(c.from)}
                          </span>
                          <ArrowRight className="h-3 w-3 text-crm-muted" aria-hidden />
                          <span className={`font-semibold tabular-nums ${c.to === null ? "text-crm-muted" : "text-crm-ink"}`}>
                            {formatRupees(c.to)}
                          </span>
                        </li>
                      ))}
                    </ul>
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
          itemLabel="changes"
          onPageChange={(p) => setPage(Math.min(Math.max(1, p), totalPages))}
          onPageSizeChange={(size) => {
            setPageSize(size);
            setPage(1);
          }}
        />
      )}
    </>
  );
}

// ── Small building blocks ─────────────────────────────────────────────────────

function Cell({ children, className = "", last = false }: { children: React.ReactNode; className?: string; last?: boolean }) {
  return (
    <td className={`whitespace-nowrap px-4 py-3.5 text-crm-ink ${last ? "" : "border-r border-crm-line/40"} ${className}`}>
      {children}
    </td>
  );
}

function SetupBanner() {
  return (
    <div className="mx-5 my-4 flex items-start gap-3 rounded-crm border border-crm-line bg-crm-cream p-4 sm:mx-6">
      <Database className="mt-0.5 h-4 w-4 shrink-0 text-crm-red" aria-hidden />
      <div className="text-sm">
        <p className="font-semibold text-crm-ink">One-time database setup needed</p>
        <p className="mt-0.5 text-crm-ink-soft">
          Run <code className="rounded-[3px] bg-crm-cream-deep px-1 py-0.5 text-xs">supabase/migrations/20261128_diet_prices.sql</code> in the
          Supabase SQL editor, then click Refresh. Until then the subscribe page keeps its built-in prices.
        </p>
      </div>
    </div>
  );
}

function ErrorBanner({ message }: { message: string }) {
  return (
    <div className="mx-5 my-4 flex items-start gap-3 rounded-crm border border-crm-red/30 bg-crm-red-soft p-3 sm:mx-6">
      <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-crm-red-deep" aria-hidden />
      <p className="text-sm text-crm-red-deep">{message}</p>
    </div>
  );
}
