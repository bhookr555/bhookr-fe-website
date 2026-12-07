import { NextRequest, NextResponse } from "next/server";
import { syncMetaLeads } from "@/lib/meta/lead-ads";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

/**
 * GET /api/cron/sync-meta-leads
 * Safety net for the Meta webhook: retries failed events and back-fills any
 * Facebook / Instagram lead from the last 48h that never reached us.
 * Vercel Cron sends `Authorization: Bearer $CRON_SECRET`.
 */
export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const hours = Math.min(24 * 90, Math.max(1, Number(req.nextUrl.searchParams.get("hours")) || 48));
  try {
    const summary = await syncMetaLeads({ sinceHours: hours });
    return NextResponse.json({ success: true, sinceHours: hours, ...summary });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Meta sync failed";
    console.error("[cron/sync-meta-leads]", message);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
