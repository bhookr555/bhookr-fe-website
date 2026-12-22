"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { CalendarClock, X } from "lucide-react";
import { addDays, followupDateError, formatDay, istToday, type FollowupInput } from "@/lib/crm/followups";

/**
 * "Which day should we follow up?" pop-up.
 *
 *   const followup = await askFollowup({ leadName });
 *   if (!followup) return; // cancelled
 *
 * Used when a lead is marked Followup pending, Hot prospect or Future prospect, and to reschedule one.
 * <FollowupDialogHost /> is mounted once in the CRM layout.
 */
interface Ask {
  leadName?: string | null;
  mode?: "create" | "reschedule";
  initial?: { dueDate?: string; dueTime?: string | null };
}
type Pending = Ask & { id: number; resolve: (v: FollowupInput | null) => void };

let pending: Pending | null = null;
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export function askFollowup(ask: Ask): Promise<FollowupInput | null> {
  pending?.resolve(null);
  return new Promise((resolve) => {
    pending = { ...ask, id: nextId++, resolve };
    emit();
  });
}

function finish(value: FollowupInput | null) {
  const p = pending;
  pending = null;
  emit();
  p?.resolve(value);
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};

export function FollowupDialogHost() {
  const current = useSyncExternalStore(subscribe, () => pending, () => null);
  return current ? <FollowupDialog key={current.id} ask={current} /> : null;
}

const inputClass =
  "h-10 w-full rounded-crm border border-crm-line bg-crm-surface px-3 text-sm text-crm-ink placeholder:text-crm-muted/70 focus:border-crm-ink focus:outline-none focus:ring-2 focus:ring-crm-ink/10";

function FollowupDialog({ ask }: { ask: Pending }) {
  const reschedule = ask.mode === "reschedule";
  const today = istToday();
  const [dueDate, setDueDate] = useState(ask.initial?.dueDate ?? "");
  const [dueTime, setDueTime] = useState(ask.initial?.dueTime?.slice(0, 5) ?? "");
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  const firstRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLFormElement>(null);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    firstRef.current?.focus();
    // Capture phase: Esc closes only this pop-up, not a form or drawer behind it.
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        finish(null);
      } else if (e.key === "Tab" && panelRef.current) {
        const items = panelRef.current.querySelectorAll<HTMLElement>("button, input, textarea");
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last?.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first?.focus(); }
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      before?.focus?.();
    };
  }, []);

  const quick = [
    { label: "Today", day: today },
    { label: "Tomorrow", day: addDays(today, 1) },
    { label: "In 3 days", day: addDays(today, 3) },
    { label: "In a week", day: addDays(today, 7) },
  ];

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const invalid = followupDateError(dueDate, dueTime);
    if (invalid) return setError(invalid);
    finish({ dueDate, dueTime: dueTime || null, note: note.trim() || null });
  };

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center bg-crm-scrim/50 backdrop-blur-[1px] sm:items-center sm:p-4"
      onMouseDown={(e) => e.target === e.currentTarget && finish(null)}
    >
      <form
        ref={panelRef}
        onSubmit={submit}
        noValidate
        role="dialog"
        aria-modal="true"
        aria-labelledby="followup-title"
        className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-t-crm border border-crm-line bg-crm-surface shadow-2xl sm:rounded-crm"
      >
        <div className="flex items-start justify-between gap-3 border-b border-crm-line p-5">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-crm bg-crm-red-soft text-crm-red-deep">
              <CalendarClock className="h-5 w-5" aria-hidden />
            </span>
            <div className="min-w-0">
              <h3 id="followup-title" className="text-base font-bold text-crm-ink">
                {reschedule ? "Reschedule followup" : "When should we follow up?"}
              </h3>
              {ask.leadName && <p className="truncate text-xs text-crm-muted">{ask.leadName}</p>}
            </div>
          </div>
          <button
            type="button"
            onClick={() => finish(null)}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-crm text-crm-muted hover:bg-crm-cream-deep hover:text-crm-ink"
            aria-label="Close"
          >
            <X className="h-[18px] w-[18px]" aria-hidden />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {reschedule && ask.initial?.dueDate && (
            <p className="text-sm text-crm-ink-soft">
              Now set for <span className="font-semibold text-crm-ink">{formatDay(ask.initial.dueDate)}</span>
            </p>
          )}
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {quick.map((q, i) => (
              <button
                key={q.day}
                ref={i === 0 ? firstRef : undefined}
                type="button"
                aria-pressed={dueDate === q.day}
                onClick={() => { setDueDate(q.day); setError(null); }}
                className={`h-9 rounded-crm border px-2 text-xs font-medium transition-colors ${
                  dueDate === q.day
                    ? "border-crm-ink bg-crm-solid text-white"
                    : "border-crm-line bg-crm-surface text-crm-ink-soft hover:border-crm-ink"
                }`}
              >
                {q.label}
              </button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-crm-ink-soft">Date <span className="text-crm-red">*</span></span>
              <input
                type="date"
                value={dueDate}
                min={today}
                max={addDays(today, 366)}
                onChange={(e) => { setDueDate(e.target.value); setError(null); }}
                className={inputClass}
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-crm-ink-soft">Time (optional)</span>
              <input type="time" value={dueTime} onChange={(e) => { setDueTime(e.target.value); setError(null); }} className={inputClass} />
            </label>
          </div>
          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-crm-ink-soft">{reschedule ? "Reason (optional)" : "Note (optional)"}</span>
            <textarea
              value={note}
              onChange={(e) => setNote(e.target.value)}
              rows={2}
              maxLength={1000}
              placeholder={reschedule ? "Asked to call later…" : "What to talk about…"}
              className={`${inputClass} h-auto py-2`}
            />
          </label>
          {error && <p role="alert" className="text-sm text-crm-red-deep">{error}</p>}
        </div>

        <div className="flex justify-end gap-2 border-t border-crm-line bg-crm-cream/50 p-4">
          <button
            type="button"
            onClick={() => finish(null)}
            className="inline-flex h-10 items-center rounded-crm border border-crm-line bg-crm-surface px-4 text-sm font-medium text-crm-ink hover:border-crm-ink"
          >
            Cancel
          </button>
          <button type="submit" className="inline-flex h-10 items-center rounded-crm bg-crm-red px-4 text-sm font-semibold text-white hover:bg-crm-red-hover">
            {reschedule ? "Reschedule" : "Set followup"}
          </button>
        </div>
      </form>
    </div>
  );
}
