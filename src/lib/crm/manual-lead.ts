/**
 * Leads added by hand from the CRM ("Add lead" form). Safe for client and server.
 *
 * Stored in `leads` with lead_source = 'manual', manual_channel = the channel below
 * and added_by = the CRM user's email. They get a BHK-C-… lead code.
 * Option values match what the website form saves, so reports group them together.
 */

/** Window event fired after a lead is added (detail: { leadCode }), so an open dashboard can show it. */
export const LEAD_ADDED_EVENT = "crm:lead-added";

export const MANUAL_LEAD_CHANNELS = [
  { value: "walk_in", label: "Walk-in" },
  { value: "phone_call", label: "Phone call" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "instagram_dm", label: "Instagram DM" },
  { value: "referral", label: "Referral" },
  { value: "event", label: "Event / stall" },
  { value: "other", label: "Other" },
] as const;

export type ManualLeadChannel = (typeof MANUAL_LEAD_CHANNELS)[number]["value"];

export const MANUAL_LEAD_GOALS = [
  { value: "weight_loss", label: "Weight loss" },
  { value: "gain_muscle", label: "Gain muscle" },
  { value: "balanced_diet", label: "Balanced diet" },
  { value: "sport_specific", label: "Sport specific" },
] as const;

export const MANUAL_LEAD_DIETS = [
  { value: "low_carb_high_protein", label: "Low carb, high protein" },
  { value: "muscle_gain", label: "Muscle gain" },
  { value: "balanced_meal", label: "Balanced meal" },
  { value: "salads", label: "Salads" },
  { value: "mass_bowls", label: "Mass bowls" },
  { value: "ketogenic", label: "Ketogenic" },
] as const;

export const MANUAL_LEAD_FOOD = [
  { value: "non_veg", label: "Non-vegetarian" },
  { value: "veg", label: "Vegetarian" },
  { value: "eggtarian", label: "Eggtarian" },
] as const;

export const MANUAL_LEAD_MEALS = ["Breakfast", "Lunch", "Dinner"] as const;

export const MANUAL_LEAD_DURATIONS = [
  { value: "7_days", label: "7 days" },
  { value: "monthly", label: "Monthly" },
] as const;

export interface ManualLeadInput {
  name: string;
  phone: string;
  email?: string;
  channel: ManualLeadChannel;
  city?: string;
  address?: string;
  pinCode?: string;
  goal?: string;
  diet?: string;
  foodPreference?: string;
  /** Meals, e.g. ["Lunch", "Dinner"]; saved as "Lunch, Dinner" like the website form. */
  meals?: string[];
  subscriptionType?: string;
  /** Save even if a lead with this phone or email already exists. */
  force?: boolean;
}

export interface ManualLeadDuplicate {
  leadCode: string | null;
  name: string | null;
  phone: string | null;
  email: string | null;
  createdAt: string;
}

export function channelLabel(value?: string | null): string {
  return MANUAL_LEAD_CHANNELS.find((c) => c.value === value)?.label ?? "Added in CRM";
}

/** 10-digit Indian mobile from any typed format (+91, spaces, leading 0), or "" if invalid. */
export function cleanIndianPhone(raw: string | null | undefined): string {
  let d = String(raw ?? "").replace(/\D/g, "");
  if (d.length === 12 && d.startsWith("91")) d = d.slice(2);
  if (d.length === 11 && d.startsWith("0")) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : "";
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Field errors keyed by field name; empty object when the input is valid. */
export function validateManualLead(input: Partial<ManualLeadInput>): Record<string, string> {
  const errors: Record<string, string> = {};
  const name = String(input.name ?? "").trim();
  if (name.length < 2) errors.name = "Enter the lead's name.";
  else if (name.length > 100) errors.name = "Name is too long.";
  if (!cleanIndianPhone(input.phone)) errors.phone = "Enter a valid 10-digit mobile number.";
  const email = String(input.email ?? "").trim();
  if (email && !EMAIL_RE.test(email)) errors.email = "Enter a valid email, or leave it empty.";
  if (!MANUAL_LEAD_CHANNELS.some((c) => c.value === input.channel)) errors.channel = "Choose how they reached us.";
  const pin = String(input.pinCode ?? "").trim();
  if (pin && !/^\d{6}$/.test(pin)) errors.pinCode = "Pin code must be 6 digits.";
  return errors;
}
