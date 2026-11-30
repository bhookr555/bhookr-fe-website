"use client";

import { useEffect, useState } from "react";
import { applyDietPricing, type DietPricingTables } from "@/constants/subscription";

/**
 * Loads diet prices managed in CRM → Prices and hands them to the existing
 * calculation (calculateSubscriptionPrice). Until they arrive, or if the request
 * fails, the built-in prices are used, exactly as before.
 *
 * Returns true once live prices are in use (a re-render is triggered so every
 * step shows the live numbers).
 */
export function useLiveDietPricing(): boolean {
  const [live, setLive] = useState(false);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/pricing", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { source?: string; tables?: DietPricingTables } | null) => {
        if (cancelled || data?.source !== "db" || !data.tables) return;
        applyDietPricing(data.tables);
        setLive(true);
      })
      .catch(() => {
        /* keep built-in prices */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  return live;
}
