"use client";

import { useEffect } from "react";
import { Moon, Sun } from "lucide-react";
import { readCrmTheme, useCrmTheme } from "@/hooks/crm/use-crm-theme";
import { CRM_THEME_ATTR } from "@/lib/crm/theme";

/** Puts the saved theme on <html> while a CRM page is open, and removes it when leaving the CRM. */
export function CrmThemeSync() {
  const { theme } = useCrmTheme();

  useEffect(() => {
    // Read the saved value: during hydration `theme` is still the server default (light),
    // and applying that would flash a dark CRM white.
    document.documentElement.setAttribute(CRM_THEME_ATTR, readCrmTheme());
  }, [theme]);

  useEffect(() => () => document.documentElement.removeAttribute(CRM_THEME_ATTR), []);

  return null;
}

export function CrmThemeToggle() {
  const { theme, toggleTheme } = useCrmTheme();
  const label = theme === "dark" ? "Switch to light mode" : "Switch to dark mode";
  const Icon = theme === "dark" ? Sun : Moon;

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={label}
      title={label}
      className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-crm border border-crm-line bg-crm-surface text-crm-ink transition-colors hover:border-crm-ink"
    >
      <Icon className="h-[18px] w-[18px]" aria-hidden />
    </button>
  );
}
