/**
 * Lead schema as it lives in the BHOOKR Leads Google Sheet.
 * Field names mirror the sheet's column headers exactly.
 */

export interface LeadRow {
  id?: string;
  /** Readable id set by the database, e.g. BHK-W-261218-00123 (see migrations/20261218_lead_codes.sql). */
  leadCode?: string;
  sessionId?: string;
  timestamp: string | number;
  name: string;
  email: string;
  phoneNumber: string | number;
  age: number | string;
  gender: string;
  height: number | string;
  weight: number | string;
  goal: string;
  diet: string;
  foodPreference: string;
  physicalState: string;
  subscriptionType: string;
  plan: string;
  subscriptionStartDate: string;
  status: string;
  lastStepCompleted: number | string;
  totalSteps?: number;
  formStatus?: 'partial' | 'completed';
  isRepeat?: boolean;
  isDuplicate?: boolean;
  duplicateCount?: number;
  firstLeadId?: string | null;
  address?: string;
  city?: string;
  state?: string;
  pinCode?: string;
  checkoutVisited: boolean | string;
  utmSource?: string;
  utmSubSource?: string;
  foodLove?: string;
  leadSource?: "website" | "client_form" | "meta" | "both";
  /** Meta Lead Ads only: which app the instant form was filled in. */
  metaPlatform?: "facebook" | "instagram";
  /** Added by hand in the CRM: how they reached us (walk_in, phone_call, …). */
  manualChannel?: string;
  /** Added by hand in the CRM: email of the CRM user who added it. */
  addedBy?: string;
}

export interface LeadsApiResponse {
  success: boolean;
  rows: LeadRow[];
  total: number;
  error?: string;
}

export const LEAD_COLUMNS: { key: keyof LeadRow; label: string; width?: string }[] = [
  { key: "timestamp", label: "Filled on", width: "160px" },
  { key: "name", label: "Name", width: "160px" },
  { key: "phoneNumber", label: "Phone", width: "140px" },
  { key: "email", label: "Email", width: "200px" },
  { key: "address", label: "Address", width: "200px" },
  { key: "lastStepCompleted", label: "How far they got", width: "140px" },
  { key: "isRepeat", label: "Filled before?", width: "110px" },
  { key: "plan", label: "Plan", width: "180px" },
  { key: "subscriptionType", label: "Duration", width: "120px" },
  { key: "goal", label: "Goal", width: "140px" },
  { key: "diet", label: "Diet", width: "130px" },
  { key: "foodPreference", label: "Food preference", width: "130px" },
  { key: "physicalState", label: "Activity level", width: "130px" },
  { key: "subscriptionStartDate", label: "Start date", width: "120px" },
  { key: "status", label: "Status", width: "110px" },
];

/**
 * Convert snake_case / lower_with_underscores values into a readable label.
 * The form stores values like "low_carb_high_protein" — humanize for display.
 */
export function humanize(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined || value === "") return "";
  const s = String(value);
  return s
    .replace(/[_-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function parseLeadDate(input: Date | string | number | null | undefined): Date | null {
  if (input === null || input === undefined || input === "") return null;
  if (input instanceof Date) return Number.isNaN(input.getTime()) ? null : input;

  const str = String(input).trim();
  if (!str) return null;

  // Handle epoch milliseconds or seconds string (e.g. "1710000000000")
  if (/^\d{10,13}$/.test(str)) {
    const num = Number(str);
    const d = new Date(num > 1e11 ? num : num * 1000);
    if (!Number.isNaN(d.getTime())) return d;
  }

  // Handle ISO strings with timezone info like "2026-09-20T19:50:03.391Z" or "2026-09-20T19:50:03+05:30"
  if (/^\d{4}-\d{2}-\d{2}T/.test(str)) {
    const stdDate = new Date(str);
    if (!Number.isNaN(stdDate.getTime())) return stdDate;
  }

  // Handle ISO strings without timezone specifiers like "2026-08-17 18:30:00"
  const isoMatch = str.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})(?:[T\s]+(\d{1,2})[:\.](\d{2})(?:[:\.](\d{2}))?)?/);
  if (isoMatch) {
    const year = parseInt(isoMatch[1] || "0", 10);
    const month = parseInt(isoMatch[2] || "0", 10);
    const day = parseInt(isoMatch[3] || "0", 10);
    const hh = parseInt(isoMatch[4] || "12", 10);
    const mm = parseInt(isoMatch[5] || "0", 10);
    const ss = parseInt(isoMatch[6] || "0", 10);

    // If 18:30 UTC (standard Google Apps Script UTC rollover for midnight IST), adjust to 12:00 PM local
    if (hh === 18 && mm === 30) {
      return new Date(year, month - 1, day, 12, 0, 0);
    }
    return new Date(year, month - 1, day, hh, mm, ss);
  }

  // Handle slash or dash dates like "18/08/2026", "18-08-2026", "8/17/2026", "17/8/2026, 5:07:38 pm"
  const dateMatch = str.match(/^(\d{1,4})[\/\-](\d{1,2})[\/\-](\d{1,4})(?:[,\s]+(\d{1,2})[:\.](\d{2})(?:[:\.](\d{2}))?\s*(am|pm)?)?/i);
  if (dateMatch) {
    const p1 = parseInt(dateMatch[1] || "0", 10);
    const p2 = parseInt(dateMatch[2] || "0", 10);
    const p3 = parseInt(dateMatch[3] || "0", 10);
    let hh = parseInt(dateMatch[4] || "12", 10);
    const mm = parseInt(dateMatch[5] || "0", 10);
    const ss = parseInt(dateMatch[6] || "0", 10);
    const ampm = (dateMatch[7] || "").toLowerCase();

    if (ampm === "pm" && hh < 12) hh += 12;
    if (ampm === "am" && hh === 12) hh = 0;

    const year = p3 > 1000 ? p3 : (p1 > 1000 ? p1 : p3 + 2000);

    // D/M/YYYY e.g. 18/8/2026 (p1 > 12 -> p1 is day, p2 is month)
    if (p1 > 12) {
      return new Date(year, p2 - 1, p1, hh, mm, ss);
    }
    // M/D/YYYY e.g. 8/18/2026 (p2 > 12 -> p2 is day, p1 is month)
    if (p2 > 12) {
      return new Date(year, p1 - 1, p2, hh, mm, ss);
    }

    // Default for ambiguity (e.g. 05/04/2026): in Indian context (DD/MM/YYYY), p1 is day, p2 is month
    if (p3 > 1000) {
      return new Date(year, p2 - 1, p1, hh, mm, ss);
    }
    return new Date(year, p1 - 1, p2, hh, mm, ss);
  }

  const stdDate = new Date(str);
  if (!Number.isNaN(stdDate.getTime())) return stdDate;

  return null;
}

export function tsValue(v: string | number | Date | null | undefined): number {
  if (v === null || v === undefined || v === "") return 0;
  const d = parseLeadDate(v);
  return d ? d.getTime() : 0;
}

export function formatTimestamp(value: string | number | Date | null | undefined): string {
  if (value === null || value === undefined || value === "") return "—";
  const d = parseLeadDate(value);
  if (!d) return String(value);
  return d.toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}

/**
 * Checks whether a lead originated from Google Form intake or website form.
 */
/** True for leads from Meta Lead Ads (Facebook / Instagram instant forms). */
type SourceTagged = Partial<LeadRow> & { allSources?: unknown; utmSource?: string };

export function isMetaLead(lead: SourceTagged | null | undefined): boolean {
  if (!lead) return false;
  if (lead.leadSource === "meta") return true;
  return Array.isArray(lead.allSources) && lead.allSources.includes("Meta Lead");
}

/** True for leads added by hand from the CRM's "Add lead" form (or merged with one). */
export function isManualLead(lead: SourceTagged | null | undefined): boolean {
  if (!lead) return false;
  if (lead.manualChannel) return true;
  return Array.isArray(lead.allSources) && lead.allSources.includes("Added in CRM");
}

/** "facebook" | "instagram" for Meta leads, otherwise null. */
export function metaPlatformOf(lead: SourceTagged | null | undefined): "facebook" | "instagram" | null {
  if (!lead || !isMetaLead(lead)) return null;
  const p = String(lead.metaPlatform || lead.utmSource || "").toLowerCase();
  return p.includes("insta") ? "instagram" : "facebook";
}

export function isGoogleFormLead(lead: LeadRow | Record<string, any> | null | undefined): boolean {
  if (!lead) return false;
  const l = lead as any;
  if (l.leadSource === "client_form" || l.lead_source === "client_form") return true;
  const src = String(l.utmSource || l.utm_source || "").toLowerCase().trim();
  const sub = String(l.utmSubSource || l.utm_sub_source || "").toLowerCase().trim();
  return (
    src.includes("google_form") ||
    src.includes("client_form") ||
    sub.includes("google_form") ||
    sub.includes("client_form")
  );
}

