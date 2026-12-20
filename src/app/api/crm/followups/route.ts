import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { canSeeAllFollowups, isDay, istToday, type FollowupRow, type FollowupsResponse } from "@/lib/crm/followups";
import { FOLLOWUP_COLUMNS, FOLLOWUP_SETUP_ERROR, isMissingTable, requireFollowups } from "@/lib/crm/followups-server";

export const dynamic = "force-dynamic";

/** Characters that would break a PostgREST or() filter or act as LIKE wildcards. */
function cleanSearch(v: string): string {
  return v.replace(/[%_,()*\\:"']/g, " ").trim().slice(0, 100);
}

/**
 * GET /api/crm/followups?from=&to=&status=open|done|all&by=&search=&page=&pageSize=
 * Followup reminders by due day, plus overdue / today / upcoming counts.
 * Admin roles see everyone's; everyone else only the ones they created.
 * ?summary=1 returns the counts only.
 */
export async function GET(req: NextRequest) {
  const access = await requireFollowups(req, "read");
  if (access instanceof NextResponse) return access;

  const sp = req.nextUrl.searchParams;
  const seesAll = canSeeAllFollowups(access);
  const today = istToday();

  const openCount = () => {
    const q = supabaseAdmin.from("crm_followups").select("id", { count: "exact", head: true }).eq("status", "open");
    return seesAll ? q : q.eq("created_by_email", access.email);
  };

  const buildList = () => {
    const page = Math.max(1, Number(sp.get("page")) || 1);
    const pageSize = Math.min(100, Math.max(10, Number(sp.get("pageSize")) || 25));
    const from = sp.get("from");
    const to = sp.get("to");
    const status = sp.get("status") || "open";
    const by = (sp.get("by") || "").trim().toLowerCase();
    const search = cleanSearch(sp.get("search") || "");

    let q = supabaseAdmin.from("crm_followups").select(FOLLOWUP_COLUMNS, { count: "exact" });
    if (!seesAll) q = q.eq("created_by_email", access.email);
    else if (by) q = q.eq("created_by_email", by);
    if (status === "open" || status === "done") q = q.eq("status", status);
    if (isDay(from)) q = q.gte("due_date", from);
    if (isDay(to)) q = q.lte("due_date", to);
    if (search) {
      const s = `%${search}%`;
      q = q.or(`lead_name.ilike.${s},lead_email.ilike.${s},lead_phone.ilike.${s},lead_code.ilike.${s}`);
    }
    return q
      .order("due_date", { ascending: true })
      .order("due_time", { ascending: true, nullsFirst: false })
      .order("id", { ascending: true })
      .range((page - 1) * pageSize, page * pageSize - 1);
  };

  const summaryOnly = sp.get("summary") === "1";
  const [overdue, dueToday, upcoming, list, people] = await Promise.all([
    openCount().lt("due_date", today),
    openCount().eq("due_date", today),
    openCount().gt("due_date", today),
    summaryOnly ? null : buildList(),
    summaryOnly || !seesAll
      ? null
      : supabaseAdmin
          .from("crm_followups")
          .select("created_by_email, created_by_name")
          .order("created_at", { ascending: false })
          .limit(1000),
  ]);

  // HEAD counts carry no error body, so a missing table shows up as a null count.
  const error = list?.error ?? overdue.error ?? dueToday.error ?? upcoming.error;
  if (error || overdue.count === null) {
    const probe = list?.error ?? (await supabaseAdmin.from("crm_followups").select("id").limit(1)).error ?? error;
    const setupRequired = isMissingTable(probe);
    if (!setupRequired) console.error("[followups] read failed:", probe?.message);
    return NextResponse.json(
      { success: false, setupRequired, error: setupRequired ? FOLLOWUP_SETUP_ERROR : "Could not load followups." },
      { status: setupRequired ? 503 : 500 }
    );
  }

  const creators = new Map<string, string | null>();
  for (const p of people?.data ?? []) {
    if (p.created_by_email && !creators.has(p.created_by_email)) creators.set(p.created_by_email, p.created_by_name);
  }

  const body: FollowupsResponse = {
    success: true,
    seesAll,
    counts: { overdue: overdue.count ?? 0, today: dueToday.count ?? 0, upcoming: upcoming.count ?? 0 },
    ...(list ? { rows: (list.data ?? []) as FollowupRow[], total: list.count ?? 0 } : {}),
    ...(people ? { creators: [...creators].map(([email, name]) => ({ email, name })) } : {}),
  };
  return NextResponse.json(body, { headers: { "Cache-Control": "private, no-store" } });
}
