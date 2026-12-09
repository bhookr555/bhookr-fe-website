"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { ArrowRight, Eye, EyeOff, Key, Loader2, UserCog } from "lucide-react";
import { toast } from "sonner";
import { useCrmAccess } from "@/hooks/crm/use-crm-access";

/**
 * Account settings. Staff, roles and permissions moved to People
 * (/crm/people), which only the super admin can open.
 */
export default function CrmSettingsPage() {
  const { access, isSuperAdmin } = useCrmAccess();
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [show, setShow] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 8) return setError("Password must be at least 8 characters.");
    if (password !== confirm) return setError("Passwords don't match.");

    setSaving(true);
    try {
      const res = await fetch("/api/crm/auth/users", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "change-self-password", newPassword: password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.success) throw new Error(data.error || "Couldn't change the password");
      toast.success("Password changed");
      setPassword("");
      setConfirm("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't change the password");
    } finally {
      setSaving(false);
    }
  };

  const input =
    "h-10 w-full rounded-crm border border-crm-line bg-crm-surface px-3 text-sm text-crm-ink placeholder:text-crm-muted/70 focus:border-crm-ink focus:outline-none focus:ring-2 focus:ring-crm-ink/10";

  return (
    <div className="mx-auto max-w-lg space-y-5">
      <div>
        <h1 className="text-2xl text-crm-ink">Settings</h1>
        {access && (
          <p className="mt-1 text-xs text-crm-muted">
            Signed in as <span className="font-medium text-crm-ink-soft">{access.email || "local dev"}</span> ·{" "}
            {access.roleLabel}
          </p>
        )}
      </div>

      {isSuperAdmin && (
        <Link
          href="/crm/people"
          className="flex items-center gap-3 rounded-crm border border-crm-line bg-crm-surface p-4 transition-colors hover:border-crm-ink"
        >
          <span className="flex h-10 w-10 items-center justify-center rounded-crm bg-crm-red/10 text-crm-red">
            <UserCog className="h-5 w-5" aria-hidden />
          </span>
          <span className="flex-1">
            <span className="block text-sm font-semibold text-crm-ink">People, roles &amp; permissions</span>
            <span className="block text-xs text-crm-muted">Add staff, create roles and choose what each role can see or update.</span>
          </span>
          <ArrowRight className="h-4 w-4 text-crm-muted" aria-hidden />
        </Link>
      )}

      <section className="rounded-crm border border-crm-line bg-crm-surface p-6">
        <div className="mb-4 flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-crm bg-crm-red/10 text-crm-red">
            <Key className="h-5 w-5" aria-hidden />
          </span>
          <div>
            <h2 className="text-base font-semibold text-crm-ink">Change password</h2>
            <p className="text-xs text-crm-muted">At least 8 characters.</p>
          </div>
        </div>

        <form onSubmit={submit} noValidate className="space-y-4">
          <div>
            <label htmlFor="new-password" className="mb-1.5 block text-sm font-medium text-crm-ink">New password</label>
            <div className="relative">
              <input
                id="new-password"
                type={show ? "text" : "password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
                className={`${input} pr-10`}
              />
              <button
                type="button"
                onClick={() => setShow((s) => !s)}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-crm-muted hover:text-crm-ink"
                aria-label={show ? "Hide password" : "Show password"}
              >
                {show ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
              </button>
            </div>
          </div>
          <div>
            <label htmlFor="confirm-password" className="mb-1.5 block text-sm font-medium text-crm-ink">Confirm password</label>
            <input
              id="confirm-password"
              type={show ? "text" : "password"}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              autoComplete="new-password"
              className={input}
            />
          </div>
          {error && <p role="alert" className="text-sm font-medium text-crm-red-deep">{error}</p>}
          <div className="flex justify-end border-t border-crm-line pt-4">
            <button
              type="submit"
              disabled={saving}
              className="inline-flex h-10 items-center gap-2 rounded-crm bg-crm-red px-4 text-sm font-semibold text-white transition-colors hover:bg-crm-red-hover disabled:opacity-60"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}
              Update password
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
