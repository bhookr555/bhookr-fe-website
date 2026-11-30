/**
 * Diet price management: shapes and helpers shared by the CRM and the subscribe flow.
 * Safe to import in the browser (no secrets, no DB access).
 */
import {
  DIET_TYPES,
  FOOD_PREFERENCES,
  type DietPricingTable,
  type DietPricingTables,
  type MealPricing,
} from "@/constants/subscription";

export type PriceDuration = "monthly" | "7_days";

export const PRICE_DURATIONS: { value: PriceDuration; label: string; short: string }[] = [
  { value: "monthly", label: "1 month (30 days)", short: "1 month" },
  { value: "7_days", label: "7-day trial", short: "7-day trial" },
];

export type PriceField = "breakfast" | "lunch" | "dinner" | "three_meal";

export const PRICE_FIELDS: { key: PriceField; label: string; hint: string }[] = [
  { key: "breakfast", label: "Breakfast", hint: "Lite plan, breakfast only" },
  { key: "lunch", label: "Lunch", hint: "Lite plan, lunch only" },
  { key: "dinner", label: "Dinner", hint: "Lite plan, dinner only" },
  { key: "three_meal", label: "All 3 meals", hint: "Elite plan" },
];

export const MAX_PRICE = 1_000_000;

/** One row of `diet_prices`. Prices are whole rupees for the full duration. */
export interface DietPriceRow {
  id: string;
  duration: PriceDuration;
  diet_type: string;
  food_preference: string;
  breakfast: number;
  lunch: number;
  dinner: number;
  three_meal: number;
  updated_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface PriceChange {
  field: PriceField;
  from: number | null;
  to: number | null;
}

/** One row of `diet_price_audit`. */
export interface DietPriceAuditRow {
  id: string;
  price_id: string | null;
  action: "create" | "update" | "delete";
  duration: PriceDuration;
  diet_type: string;
  food_preference: string;
  changes: PriceChange[];
  actor_email: string | null;
  actor_role: string | null;
  created_at: string;
}

export function dietLabel(value: string): string {
  return DIET_TYPES.find((d) => d.value === value)?.label ?? value;
}

export function foodLabel(value: string): string {
  return FOOD_PREFERENCES.find((f) => f.value === value)?.label ?? value;
}

export function durationLabel(value: string): string {
  return PRICE_DURATIONS.find((d) => d.value === value)?.short ?? value;
}

export function priceFieldLabel(value: string): string {
  return PRICE_FIELDS.find((f) => f.key === value)?.label ?? value;
}

export function formatRupees(value: number | null | undefined): string {
  if (value === null || value === undefined) return "—";
  return `₹${Number(value).toLocaleString("en-IN")}`;
}

/** DB rows → the exact table shape calculateSubscriptionPrice() reads. */
export function rowsToPricingTables(
  rows: Pick<DietPriceRow, "duration" | "diet_type" | "food_preference" | "breakfast" | "lunch" | "dinner" | "three_meal">[]
): DietPricingTables {
  const tables: DietPricingTables = { monthly: {}, "7_days": {} };
  for (const r of rows) {
    const table: DietPricingTable | undefined = tables[r.duration];
    if (!table) continue;
    const meal: MealPricing = {
      breakfast: Number(r.breakfast) || 0,
      lunch: Number(r.lunch) || 0,
      dinner: Number(r.dinner) || 0,
      threeMeal: Number(r.three_meal) || 0,
    };
    (table[r.diet_type] ??= {})[r.food_preference] = meal;
  }
  return tables;
}

/**
 * What customers will pay per plan for one row, using the same rules as
 * calculateSubscriptionPrice() (Lite = one meal, Standard = two meals summed,
 * Elite = the all-3-meals price). Shown in the CRM so admins see the effect.
 */
export function planPricePreview(p: Pick<DietPriceRow, "breakfast" | "lunch" | "dinner" | "three_meal">) {
  return [
    { plan: "Lite · Breakfast", amount: p.breakfast },
    { plan: "Lite · Lunch", amount: p.lunch },
    { plan: "Lite · Dinner", amount: p.dinner },
    { plan: "Standard · Breakfast + Lunch", amount: p.breakfast + p.lunch },
    { plan: "Standard · Breakfast + Dinner", amount: p.breakfast + p.dinner },
    { plan: "Standard · Lunch + Dinner", amount: p.lunch + p.dinner },
    { plan: "Elite · All 3 meals", amount: p.three_meal },
  ];
}

export interface PriceInput {
  duration: string;
  dietType: string;
  foodPreference: string;
  breakfast: unknown;
  lunch: unknown;
  dinner: unknown;
  threeMeal: unknown;
}

export type PriceInputErrors = Partial<Record<"duration" | "dietType" | "foodPreference" | PriceField, string>>;

function toPrice(value: unknown): number | null {
  if (value === "" || value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isInteger(n) && n >= 0 && n <= MAX_PRICE ? n : null;
}

/** Validates a create/update form. Returns clean numbers when valid. */
export function validatePriceInput(input: PriceInput): {
  errors: PriceInputErrors;
  values?: { duration: PriceDuration; dietType: string; foodPreference: string; breakfast: number; lunch: number; dinner: number; threeMeal: number };
} {
  const errors: PriceInputErrors = {};
  if (!PRICE_DURATIONS.some((d) => d.value === input.duration)) errors.duration = "Choose a duration";
  if (!DIET_TYPES.some((d) => d.value === input.dietType)) errors.dietType = "Choose a diet";
  if (!FOOD_PREFERENCES.some((f) => f.value === input.foodPreference)) errors.foodPreference = "Choose a food preference";

  const prices = {
    breakfast: toPrice(input.breakfast),
    lunch: toPrice(input.lunch),
    dinner: toPrice(input.dinner),
    three_meal: toPrice(input.threeMeal),
  };
  for (const f of PRICE_FIELDS) {
    if (prices[f.key] === null) errors[f.key] = `Enter a whole number from 0 to ${MAX_PRICE.toLocaleString("en-IN")}`;
  }
  // The subscribe page treats "All 3 meals = 0" as "combination not available".
  if (prices.three_meal === 0) errors.three_meal = "Must be above ₹0. To stop selling this combination, delete it instead.";

  if (Object.keys(errors).length > 0) return { errors };
  return {
    errors,
    values: {
      duration: input.duration as PriceDuration,
      dietType: input.dietType,
      foodPreference: input.foodPreference,
      breakfast: prices.breakfast!,
      lunch: prices.lunch!,
      dinner: prices.dinner!,
      threeMeal: prices.three_meal!,
    },
  };
}
