"use client";

import { useEffect, useSyncExternalStore } from "react";
import { LoaderCircle } from "lucide-react";

/**
 * Full-screen "please wait" overlay: blurred, dimmed screen with a centred
 * spinner. Used while a lead status is being saved, so nobody clicks another
 * lead mid-save.
 *
 *   await withBlockingLoader(saveStatus(), "Updating status…");
 *
 * Calls can overlap (a counter tracks them); the overlay stays until the last
 * one finishes. <BlockingLoaderHost /> is mounted once in the CRM layout.
 */

type State = { count: number; label: string };
let state: State = { count: 0, label: "" };
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

function show(label: string) {
  state = { count: state.count + 1, label };
  emit();
}

function hide() {
  state = { count: Math.max(0, state.count - 1), label: state.label };
  emit();
}

export async function withBlockingLoader<T>(work: Promise<T> | (() => Promise<T>), label = "Updating status…"): Promise<T> {
  show(label);
  try {
    return await (typeof work === "function" ? work() : work);
  } finally {
    hide();
  }
}

const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => listeners.delete(l);
};
const getSnapshot = () => state;
const getServerSnapshot = () => state;

export function BlockingLoaderHost() {
  const { count, label } = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  const active = count > 0;

  // Block keyboard input while saving (mouse is blocked by the overlay itself).
  useEffect(() => {
    if (!active) return;
    const stop = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener("keydown", stop, true);
    return () => window.removeEventListener("keydown", stop, true);
  }, [active]);

  if (!active) return null;

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-busy="true"
      aria-label={label}
      // Blocks clicks at once; fades in after 150 ms so very quick saves don't flash.
      style={{ animation: "crm-overlay-in 150ms ease-out 150ms both" }}
      className="fixed inset-0 z-[100] flex items-center justify-center bg-crm-scrim/30 backdrop-blur-sm"
    >
      <div className="flex flex-col items-center gap-3 rounded-crm border border-crm-line bg-crm-surface px-8 py-6 shadow-[0_24px_48px_-12px_rgba(31,27,24,0.35)]">
        <LoaderCircle className="h-9 w-9 animate-spin text-crm-red" aria-hidden />
        <p className="text-sm font-semibold text-crm-ink" role="status">
          {label}
        </p>
      </div>
    </div>
  );
}
