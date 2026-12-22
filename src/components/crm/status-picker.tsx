"use client";

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, LoaderCircle } from "lucide-react";
import { PIPELINE_STATUSES, getStatusMeta, type PipelineStatus } from "@/lib/crm/pipeline";
import { needsReminder } from "@/lib/crm/followups";
import { STATUS_ICON } from "@/components/crm/status-visuals";

const GROUPS: { key: "open" | "unreachable" | "closed"; label: string }[] = [
  { key: "open", label: "In progress" },
  { key: "unreachable", label: "Can't reach" },
  { key: "closed", label: "Closed" },
];

/** Statuses in menu order: grouped, keeping the team's order inside each group. */
const ORDERED = GROUPS.flatMap((g) => PIPELINE_STATUSES.filter((s) => s.group === g.key));

/**
 * Lead status dropdown where every option shows its own colour.
 *
 * A native <select> can't do this reliably (Chrome and Safari on macOS draw the
 * menu themselves and ignore option colours), so this is a small listbox.
 * The menu is portalled to the CRM root with fixed positioning, so table scroll
 * containers never clip it. Keyboard: ↑ ↓ Home End to move, Enter to pick,
 * Esc to close, type a letter to jump.
 */
export function StatusPicker({
  value,
  onChange,
  disabled,
  saving,
  size = "sm",
  ariaLabel = "Change lead status",
  prefix,
}: {
  value: string;
  onChange: (next: PipelineStatus) => void;
  disabled?: boolean;
  saving?: boolean;
  size?: "sm" | "md";
  ariaLabel?: string;
  /** Optional text before the label, e.g. "Move to:". */
  prefix?: string;
}) {
  const current = getStatusMeta(value as PipelineStatus);
  const CurrentIcon = STATUS_ICON[current.value];
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<{ top: number; left: number; maxHeight: number; up: boolean } | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const listId = useId();

  const place = useCallback(() => {
    const r = buttonRef.current?.getBoundingClientRect();
    if (!r) return;
    const width = 240;
    const below = window.innerHeight - r.bottom - 8;
    const above = r.top - 8;
    const up = below < 280 && above > below;
    const maxHeight = Math.min(420, Math.max(160, up ? above : below));
    const left = Math.min(Math.max(8, r.left), window.innerWidth - width - 8);
    setPos({ top: up ? r.top - 4 : r.bottom + 4, left, maxHeight, up });
  }, []);

  const openMenu = () => {
    if (disabled || saving) return;
    setActive(Math.max(0, ORDERED.findIndex((s) => s.value === current.value)));
    place();
    setOpen(true);
  };
  const close = (focusButton = true) => {
    setOpen(false);
    if (focusButton) buttonRef.current?.focus();
  };
  const pick = (v: PipelineStatus) => {
    close();
    // Picking a reminder status again lets the person set or change the day.
    if (v !== current.value || needsReminder(v)) onChange(v);
  };

  useLayoutEffect(() => {
    if (!open) return;
    listRef.current?.focus();
    listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)?.scrollIntoView({ block: "nearest" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!listRef.current?.contains(t) && !buttonRef.current?.contains(t)) close(false);
    };
    const onMove = () => place();
    document.addEventListener("mousedown", onDown);
    window.addEventListener("resize", onMove);
    window.addEventListener("scroll", onMove, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      window.removeEventListener("resize", onMove);
      window.removeEventListener("scroll", onMove, true);
    };
  }, [open, place]);

  const onListKey = (e: React.KeyboardEvent) => {
    const move = (i: number) => {
      const next = (i + ORDERED.length) % ORDERED.length;
      setActive(next);
      listRef.current?.querySelector<HTMLElement>(`[data-index="${next}"]`)?.scrollIntoView({ block: "nearest" });
    };
    if (e.key === "ArrowDown") { e.preventDefault(); move(active + 1); }
    else if (e.key === "ArrowUp") { e.preventDefault(); move(active - 1); }
    else if (e.key === "Home") { e.preventDefault(); move(0); }
    else if (e.key === "End") { e.preventDefault(); move(ORDERED.length - 1); }
    else if (e.key === "Enter" || e.key === " ") { e.preventDefault(); pick(ORDERED[active]!.value); }
    else if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); close(); }
    else if (e.key.length === 1 && /\w/.test(e.key)) {
      const k = e.key.toLowerCase();
      const from = ORDERED.findIndex((s, i) => i > active && s.label.toLowerCase().startsWith(k));
      const idx = from >= 0 ? from : ORDERED.findIndex((s) => s.label.toLowerCase().startsWith(k));
      if (idx >= 0) move(idx);
    }
  };

  const sm = size === "sm";

  return (
    <>
      <button
        ref={buttonRef}
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          if (open) close(); else openMenu();
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); openMenu(); }
        }}
        disabled={disabled || saving}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={`${ariaLabel}: ${current.label}`}
        className={`inline-flex max-w-full items-center gap-1.5 rounded-crm border font-semibold transition-[filter,box-shadow] hover:brightness-95 focus:outline-none focus-visible:ring-2 focus-visible:ring-crm-ink/25 disabled:cursor-not-allowed disabled:opacity-70 ${
          sm ? "h-7 px-2 text-[11px]" : "h-10 px-3 text-sm"
        } ${current.pill}`}
      >
        {saving ? (
          <LoaderCircle className={`${sm ? "h-3.5 w-3.5" : "h-4 w-4"} shrink-0 animate-spin`} aria-hidden />
        ) : (
          <CurrentIcon className={`${sm ? "h-3.5 w-3.5" : "h-4 w-4"} shrink-0`} aria-hidden />
        )}
        <span className="truncate">
          {prefix && <span className="font-normal opacity-80">{prefix} </span>}
          {current.label}
        </span>
        {!disabled && <ChevronDown className={`${sm ? "h-3 w-3" : "h-4 w-4"} shrink-0 opacity-70`} aria-hidden />}
      </button>

      {open &&
        pos &&
        createPortal(
          <div
            ref={listRef}
            id={listId}
            role="listbox"
            tabIndex={-1}
            aria-label={ariaLabel}
            aria-activedescendant={`${listId}-${active}`}
            onKeyDown={onListKey}
            onClick={(e) => e.stopPropagation()}
            style={{
              position: "fixed",
              left: pos.left,
              top: pos.up ? undefined : pos.top,
              bottom: pos.up ? window.innerHeight - pos.top : undefined,
              maxHeight: pos.maxHeight,
              width: 240,
            }}
            className="crm-scroll z-[60] overflow-y-auto rounded-crm border border-crm-line bg-crm-surface p-1.5 shadow-[0_16px_40px_-12px_rgba(31,27,24,0.35)] focus:outline-none"
          >
            {GROUPS.map((g) => (
              <div key={g.key} role="group" aria-label={g.label} className="py-0.5">
                <p className="px-2 pb-1 pt-1.5 text-[10px] font-semibold uppercase tracking-[0.14em] text-crm-muted">{g.label}</p>
                {ORDERED.map((s, i) => {
                  if (s.group !== g.key) return null;
                  const Icon = STATUS_ICON[s.value];
                  const selected = s.value === current.value;
                  return (
                    <div
                      key={s.value}
                      id={`${listId}-${i}`}
                      data-index={i}
                      role="option"
                      aria-selected={selected}
                      onMouseEnter={() => setActive(i)}
                      onClick={() => pick(s.value)}
                      className={`flex cursor-pointer items-center gap-2 rounded-[6px] px-1.5 py-1 ${i === active ? "bg-crm-cream-deep" : ""}`}
                    >
                      <span className={`inline-flex min-w-0 flex-1 items-center gap-1.5 rounded-crm border px-2 py-1 text-xs font-semibold ${s.pill}`}>
                        <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden />
                        <span className="truncate">{s.label}</span>
                      </span>
                      <Check className={`h-4 w-4 shrink-0 text-crm-ink ${selected ? "" : "invisible"}`} aria-hidden />
                    </div>
                  );
                })}
              </div>
            ))}
          </div>,
          // Inside the CRM root so CRM fonts and colours apply; fixed position escapes table scroll.
          buttonRef.current?.closest(".crm-root") ?? document.body
        )}
    </>
  );
}
