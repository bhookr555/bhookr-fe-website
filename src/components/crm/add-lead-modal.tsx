"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Check, Loader2, UserPlus, X } from "lucide-react";
import { toast } from "sonner";
import type { CrmRole } from "@/lib/crm/auth";
import { askFollowup } from "@/components/crm/followup-dialog";
import { needsReminder, type FollowupInput } from "@/lib/crm/followups";
import { PIPELINE_STATUSES, saveLeadNoteApi, setPipelineStatusApi, type PipelineStatus } from "@/lib/crm/pipeline";
import {
  MANUAL_LEAD_CHANNELS,
  MANUAL_LEAD_DIETS,
  MANUAL_LEAD_DURATIONS,
  MANUAL_LEAD_FOOD,
  MANUAL_LEAD_GOALS,
  MANUAL_LEAD_MEALS,
  validateManualLead,
  type ManualLeadDuplicate,
  type ManualLeadInput,
} from "@/lib/crm/manual-lead";

type FormState = Omit<ManualLeadInput, "channel" | "force"> & { channel: string };

const EMPTY: FormState = {
  name: "",
  phone: "",
  email: "",
  channel: "",
  city: "",
  address: "",
  pinCode: "",
  goal: "",
  diet: "",
  foodPreference: "",
  meals: [],
  subscriptionType: "",
};

const inputClass =
  "h-10 w-full rounded-crm border bg-crm-surface px-3 text-sm text-crm-ink placeholder:text-crm-muted/70 focus:outline-none focus:ring-2";

function fieldClass(error?: string) {
  return `${inputClass} ${
    error ? "border-crm-red focus:border-crm-red focus:ring-crm-red/15" : "border-crm-line focus:border-crm-ink focus:ring-crm-ink/10"
  }`;
}

export function AddLeadModal({
  open,
  role,
  onClose,
  onCreated,
}: {
  open: boolean;
  role: CrmRole | null;
  onClose: () => void;
  /** Called after the lead is saved, with its lead code. */
  onCreated: (leadCode: string | null) => void;
}) {
  const [form, setForm] = useState<FormState>(EMPTY);
  const [status, setStatus] = useState<PipelineStatus>("new");
  const [note, setNote] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [duplicates, setDuplicates] = useState<ManualLeadDuplicate[] | null>(null);
  const [saving, setSaving] = useState(false);
  /** Picked once; kept if the save has to be confirmed (possible duplicate). */
  const followupRef = useRef<FollowupInput | null>(null);
  const nameRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setForm(EMPTY);
    setStatus("new");
    setNote("");
    setErrors({});
    setDuplicates(null);
    followupRef.current = null;
    const t = setTimeout(() => nameRef.current?.focus(), 50);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  if (!open) return null;

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    if (errors[key as string]) setErrors((e) => ({ ...e, [key as string]: "" }));
    if (key === "phone" || key === "email") setDuplicates(null);
  };

  const toggleMeal = (meal: string) => {
    const meals = form.meals ?? [];
    set("meals", meals.includes(meal) ? meals.filter((m) => m !== meal) : [...meals, meal]);
  };

  const submit = async (force: boolean) => {
    const found = validateManualLead(form as Partial<ManualLeadInput>);
    if (Object.keys(found).length > 0) {
      setErrors(found);
      return;
    }
    if (needsReminder(status) && !followupRef.current) {
      followupRef.current = await askFollowup({ leadName: form.name });
      if (!followupRef.current) return;
    }
    setSaving(true);
    try {
      const res = await fetch("/api/crm/leads/manual", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...form, force }),
      });
      const data = await res.json().catch(() => ({}));

      if (res.status === 409 && Array.isArray(data.duplicates)) {
        setDuplicates(data.duplicates);
        return;
      }
      if (!res.ok || !data.success) {
        if (data.errors) setErrors(data.errors);
        toast.error(data.error || "Could not save the lead");
        return;
      }

      // Starting status and first note go through the normal pipeline API (and its audit log).
      const ids = { leadId: data.id as string, phone: form.phone };
      if (role && status !== "new") {
        const r = await setPipelineStatusApi(form.email || "", status, role, {
          ...ids,
          name: form.name,
          followup: followupRef.current ?? undefined,
        });
        if (!r.success) toast.error("Lead saved, but the status could not be saved", { description: r.error });
      }
      if (role && note.trim()) {
        const r = await saveLeadNoteApi(form.email || "", note.trim(), role, status, ids);
        if (!r.success) toast.error("Lead saved, but the note could not be saved", { description: r.error });
      }

      toast.success(`Lead added${data.leadCode ? ` · ${data.leadCode}` : ""}`);
      onCreated(data.leadCode ?? null);
      onClose();
    } catch {
      toast.error("Could not save the lead. Check your connection and try again.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
      onClick={onClose}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-lead-title"
        className="relative flex max-h-[92vh] w-full max-w-2xl flex-col overflow-hidden rounded-crm border border-crm-line bg-crm-surface shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between border-b border-crm-line p-5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-crm bg-crm-red-soft text-crm-red-deep">
              <UserPlus className="h-5 w-5" aria-hidden />
            </div>
            <div>
              <h3 id="add-lead-title" className="text-base font-bold text-crm-ink">
                Add lead
              </h3>
              <p className="text-xs text-crm-muted">For enquiries by phone, walk-in, WhatsApp and so on.</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-crm text-crm-muted transition-colors hover:bg-crm-cream-deep hover:text-crm-ink"
            aria-label="Close"
          >
            <X className="h-[18px] w-[18px]" aria-hidden />
          </button>
        </div>

        <form
          className="flex-1 space-y-6 overflow-y-auto p-5"
          onSubmit={(e) => {
            e.preventDefault();
            submit(false);
          }}
          noValidate
        >
          <Section title="Contact">
            <Field label="Name" required error={errors.name}>
              <input
                ref={nameRef}
                value={form.name}
                onChange={(e) => set("name", e.target.value)}
                className={fieldClass(errors.name)}
                placeholder="Full name"
                autoComplete="off"
              />
            </Field>
            <Field label="Mobile number" required error={errors.phone}>
              <input
                value={form.phone}
                onChange={(e) => set("phone", e.target.value)}
                className={fieldClass(errors.phone)}
                placeholder="98765 43210"
                inputMode="tel"
                autoComplete="off"
              />
            </Field>
            <Field label="Email" error={errors.email}>
              <input
                value={form.email}
                onChange={(e) => set("email", e.target.value)}
                className={fieldClass(errors.email)}
                placeholder="name@example.com"
                inputMode="email"
                autoComplete="off"
              />
            </Field>
            <Field label="How they reached us" required error={errors.channel}>
              <select
                value={form.channel}
                onChange={(e) => set("channel", e.target.value)}
                className={fieldClass(errors.channel)}
              >
                <option value="">Choose…</option>
                {MANUAL_LEAD_CHANNELS.map((c) => (
                  <option key={c.value} value={c.value}>
                    {c.label}
                  </option>
                ))}
              </select>
            </Field>
          </Section>

          <Section title="Location">
            <Field label="City">
              <input value={form.city} onChange={(e) => set("city", e.target.value)} className={fieldClass()} placeholder="Bengaluru" />
            </Field>
            <Field label="Pin code" error={errors.pinCode}>
              <input
                value={form.pinCode}
                onChange={(e) => set("pinCode", e.target.value)}
                className={fieldClass(errors.pinCode)}
                placeholder="560001"
                inputMode="numeric"
                maxLength={6}
              />
            </Field>
            <Field label="Address" wide>
              <input value={form.address} onChange={(e) => set("address", e.target.value)} className={fieldClass()} placeholder="House, street, area" />
            </Field>
          </Section>

          <Section title="What they want">
            <Field label="Goal">
              <Select value={form.goal} onChange={(v) => set("goal", v)} options={MANUAL_LEAD_GOALS} />
            </Field>
            <Field label="Diet">
              <Select value={form.diet} onChange={(v) => set("diet", v)} options={MANUAL_LEAD_DIETS} />
            </Field>
            <Field label="Food preference">
              <Select value={form.foodPreference} onChange={(v) => set("foodPreference", v)} options={MANUAL_LEAD_FOOD} />
            </Field>
            <Field label="Duration">
              <Select value={form.subscriptionType} onChange={(v) => set("subscriptionType", v)} options={MANUAL_LEAD_DURATIONS} />
            </Field>
            <div className="space-y-1.5 sm:col-span-2" role="group" aria-labelledby="add-lead-meals">
              <span id="add-lead-meals" className="block text-xs font-medium text-crm-ink-soft">
                Meals
              </span>
              <div className="flex flex-wrap gap-2">
                {MANUAL_LEAD_MEALS.map((meal) => {
                  const on = (form.meals ?? []).includes(meal);
                  return (
                    <button
                      key={meal}
                      type="button"
                      onClick={() => toggleMeal(meal)}
                      aria-pressed={on}
                      className={`inline-flex h-9 items-center gap-1.5 rounded-crm border px-3 text-sm transition-colors ${
                        on ? "border-crm-ink bg-crm-solid text-white" : "border-crm-line bg-crm-surface text-crm-ink-soft hover:border-crm-ink"
                      }`}
                    >
                      {on && <Check className="h-3.5 w-3.5" aria-hidden />}
                      {meal}
                    </button>
                  );
                })}
              </div>
            </div>
          </Section>

          <Section title="Follow-up">
            <Field label="Starting status">
              <select value={status} onChange={(e) => { setStatus(e.target.value as PipelineStatus); followupRef.current = null; }} className={fieldClass()}>
                {PIPELINE_STATUSES.map((s) => (
                  <option key={s.value} value={s.value}>
                    {s.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Note" wide>
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={3}
                className="w-full rounded-crm border border-crm-line bg-crm-surface p-3 text-sm text-crm-ink placeholder:text-crm-muted/70 focus:border-crm-ink focus:outline-none focus:ring-2 focus:ring-crm-ink/10"
                placeholder="What they asked, callback time…"
              />
            </Field>
          </Section>

          {duplicates && duplicates.length > 0 && (
            <div className="rounded-crm border border-amber-300 bg-amber-50 p-4" role="alert">
              <p className="flex items-center gap-2 text-sm font-semibold text-amber-900">
                <AlertTriangle className="h-4 w-4" aria-hidden />
                This person may already be a lead
              </p>
              <ul className="mt-2 space-y-1 text-xs text-amber-900">
                {duplicates.slice(0, 5).map((d, i) => (
                  <li key={`${d.leadCode}-${i}`}>
                    <span className="font-mono">{d.leadCode ?? "—"}</span> · {d.name || "No name"} · {d.phone || d.email || "—"} ·{" "}
                    {new Date(d.createdAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-amber-800">
                Search for them on the dashboard to update the existing lead, or add this as a new enquiry. Leads with the same
                phone are shown together on the dashboard either way.
              </p>
            </div>
          )}
        </form>

        <div className="flex items-center justify-end gap-2 border-t border-crm-line bg-crm-cream/50 p-4">
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-10 items-center rounded-crm border border-crm-line bg-crm-surface px-4 text-sm font-medium text-crm-ink transition-colors hover:border-crm-ink"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => submit(Boolean(duplicates?.length))}
            className="inline-flex h-10 items-center gap-2 rounded-crm bg-crm-red px-4 text-sm font-semibold text-white transition-colors hover:bg-crm-red-hover disabled:opacity-60"
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden /> : <UserPlus className="h-4 w-4" aria-hidden />}
            {duplicates?.length ? "Add as new enquiry" : "Add lead"}
          </button>
        </div>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <fieldset>
      <legend className="mb-3 text-[11px] font-semibold uppercase tracking-[0.16em] text-crm-muted">{title}</legend>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </fieldset>
  );
}

function Field({
  label,
  required,
  error,
  wide,
  children,
}: {
  label: string;
  required?: boolean;
  error?: string;
  wide?: boolean;
  children: React.ReactNode;
}) {
  return (
    <label className={`block space-y-1.5 ${wide ? "sm:col-span-2" : ""}`}>
      <span className="text-xs font-medium text-crm-ink-soft">
        {label}
        {required && <span className="text-crm-red"> *</span>}
      </span>
      {children}
      {error && <span className="block text-xs text-crm-red-deep">{error}</span>}
    </label>
  );
}

function Select({
  value,
  onChange,
  options,
}: {
  value?: string;
  onChange: (v: string) => void;
  options: readonly { value: string; label: string }[];
}) {
  return (
    <select value={value ?? ""} onChange={(e) => onChange(e.target.value)} className={fieldClass()}>
      <option value="">Not asked</option>
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}
