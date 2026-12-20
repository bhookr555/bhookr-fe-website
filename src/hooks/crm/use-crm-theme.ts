"use client";

import { useCallback, useSyncExternalStore } from "react";
import { CRM_THEME_KEY, type CrmTheme } from "@/lib/crm/theme";

const listeners = new Set<() => void>();
/** Used when the browser blocks localStorage, so the switch still works until reload. */
let fallback: CrmTheme = "light";

export function readCrmTheme(): CrmTheme {
  try {
    return localStorage.getItem(CRM_THEME_KEY) === "dark" ? "dark" : "light";
  } catch {
    return fallback;
  }
}

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  window.addEventListener("storage", onChange); // other open CRM tabs
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function useCrmTheme() {
  const theme = useSyncExternalStore<CrmTheme>(subscribe, readCrmTheme, () => "light");

  const toggleTheme = useCallback(() => {
    const next: CrmTheme = readCrmTheme() === "dark" ? "light" : "dark";
    fallback = next;
    try {
      localStorage.setItem(CRM_THEME_KEY, next);
    } catch {
      // keep the in-memory value
    }
    listeners.forEach((notify) => notify());
  }, []);

  return { theme, toggleTheme };
}
