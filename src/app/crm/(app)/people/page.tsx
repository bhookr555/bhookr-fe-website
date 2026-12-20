"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertCircle,
  Database,
  KeyRound,
  LoaderCircle,
  Lock,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UserCog,
  UserPlus,
  X,
} from "lucide-react";
import { useCrmAccess, useInvalidateCrmAccess } from "@/hooks/crm/use-crm-access";
import { LoadingBar, TableRowsSkeleton } from "@/components/crm/skeletons";
import {
  CRM_MODULES,
  FULL_ACCESS_ROLE,
  NO_PERMISSIONS,
  PERMISSION_OPTIONS,
  roleKeyFromLabel,
  type CrmModule,
  type CrmRoleRecord,
  type CrmStaffRecord,
  type PermissionLevel,
  type PermissionMap,
} from "@/lib/crm/permissions";

interface PeopleResponse {
  success: boolean;
  users?: CrmStaffRecord[];
  roles?: CrmRoleRecord[];
  me?: string;
  error?: string;
  setupRequired?: boolean;
}

const QUERY_KEY = ["crm", "people"] as const;

const LEVEL_TONE: Record<PermissionLevel, string> = {
  none: "border-crm-line bg-crm-cream-deep text-crm-muted",
  read: "border-amber-200 bg-amber-50 text-amber-800",
  write: "border-emerald-200 bg-emerald-50 text-emerald-800",
};

function formatDate(iso: string | null): string {
  if (!iso) return "Never";
  return new Date(iso).toLocaleString("en-IN", {
    timeZone: "Asia/Kolkata",
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

async function api(path: string, method: string, body?: unknown) {
  const res = await fetch(path, {
    method,
    credentials: "include",
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json().catch(() => ({}));
  if (!res.ok || !json.success) throw new Error(json.error || "Request failed");
  return json;
}

const inputClass =
  "block h-10 w-full rounded-crm border border-crm-line bg-crm-surface px-3 text-sm text-crm-ink placeholder:text-crm-muted/70 focus:border-crm-ink focus:outline-none focus:ring-2 focus:ring-crm-ink/10";

// ── Page ──────────────────────────────────────────────────────────────────────

export default function PeoplePage() {
  const { isSuperAdmin, isLoading: accessLoading } = useCrmAccess();
  const [tab, setTab] = useState<"people" | "roles">("people");

  const { data, isLoading, isFetching, refetch } = useQuery<PeopleResponse>({
    queryKey: QUERY_KEY,
    queryFn: async () => {
      const res = await fetch("/api/crm/people", { credentials: "include", cache: "no-store" });
      return res.json();
    },
    enabled: isSuperAdmin,
  });

  if (accessLoading) return null; // ModuleGuard shows the skeleton
  if (!isSuperAdmin) {
    return (
      <div className="flex min-h-[320px] flex-col items-center justify-center rounded-crm border border-crm-line bg-crm-surface p-8 text-center">
        <Lock className="h-6 w-6 text-crm-muted" aria-hidden />
        <p className="crm-display mt-4 text-lg text-crm-ink">Super admin only</p>
        <p className="mt-1 text-sm text-crm-muted">Only the super admin can manage people and permissions.</p>
      </div>
    );
  }

  const users = data?.users ?? [];
  const roles = data?.roles ?? [];

  return (
    <section className="overflow-hidden rounded-crm border border-crm-line bg-crm-surface shadow-[0_1px_2px_rgba(31,27,24,0.04)]">
      <div className="flex flex-col gap-4 p-5 sm:flex-row sm:items-end sm:justify-between sm:p-6">
        <div>
          <p className="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.16em] text-crm-red-deep">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden />
            Super admin
          </p>
          <h1 className="mt-1.5 text-2xl text-crm-ink sm:text-[1.75rem]">People</h1>
          <p className="mt-1.5 text-xs text-crm-muted">
            Who can sign in to the CRM, their role, and what each role can see or update.
          </p>
        </div>
        <button
          onClick={() => refetch()}
          disabled={isFetching}
          className="inline-flex h-10 items-center gap-2 self-start rounded-crm border border-crm-line bg-crm-surface px-3.5 text-sm font-medium text-crm-ink transition-colors hover:border-crm-ink disabled:opacity-60 sm:self-auto"
        >
          <RefreshCw className={`h-4 w-4 ${isFetching ? "animate-spin" : ""}`} aria-hidden />
          Refresh
        </button>
      </div>

      <div className="flex gap-1 border-t border-crm-line bg-crm-cream/50 px-5 pt-3 sm:px-6" role="tablist">
        {(
          [
            ["people", `People${data?.users ? ` (${users.length})` : ""}`, UserCog],
            ["roles", `Roles & permissions${data?.roles ? ` (${roles.length})` : ""}`, ShieldCheck],
          ] as const
        ).map(([key, label, Icon]) => (
          <button
            key={key}
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={`-mb-px inline-flex items-center gap-2 rounded-t-crm border px-4 py-2.5 text-sm font-medium transition-colors ${
              tab === key
                ? "border-crm-line border-b-crm-surface bg-crm-surface text-crm-ink"
                : "border-transparent text-crm-muted hover:text-crm-ink"
            }`}
          >
            <Icon className="h-4 w-4" aria-hidden />
            {label}
          </button>
        ))}
      </div>

      <div className="border-t border-crm-line">
        <LoadingBar active={isFetching && !isLoading} label="Loading people" />
      </div>

      {data?.setupRequired && (
        <div className="m-5 flex items-start gap-3 rounded-crm border border-crm-line bg-crm-cream p-4 sm:mx-6">
          <Database className="mt-0.5 h-4 w-4 shrink-0 text-crm-red" aria-hidden />
          <p className="text-sm text-crm-ink-soft">
            One-time setup: run <code className="rounded-[3px] bg-crm-cream-deep px-1 py-0.5 text-xs">supabase/migrations/20261209_crm_roles.sql</code> in the Supabase SQL editor, then Refresh.
          </p>
        </div>
      )}
      {data && !data.success && !data.setupRequired && (
        <div className="m-5 flex items-start gap-3 rounded-crm border border-crm-red/30 bg-crm-red-soft p-3 sm:mx-6">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-crm-red-deep" aria-hidden />
          <p className="text-sm text-crm-red-deep">{data.error || "Couldn't load people."}</p>
        </div>
      )}

      {tab === "people" ? (
        <PeopleTab users={users} roles={roles} loading={isLoading} />
      ) : (
        <RolesTab roles={roles} loading={isLoading} />
      )}
    </section>
  );
}

// ── People tab ────────────────────────────────────────────────────────────────

function PeopleTab({ users, roles, loading }: { users: CrmStaffRecord[]; roles: CrmRoleRecord[]; loading: boolean }) {
  const qc = useQueryClient();
  const refreshMe = useInvalidateCrmAccess();
  const [search, setSearch] = useState("");
  const [roleFilter, setRoleFilter] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [resetFor, setResetFor] = useState<CrmStaffRecord | null>(null);
  const [removeFor, setRemoveFor] = useState<CrmStaffRecord | null>(null);

  const roleLabel = useMemo(() => new Map(roles.map((r) => [r.key, r.label])), [roles]);
  const filtered = users.filter((u) => {
    if (roleFilter && u.role !== roleFilter) return false;
    const q = search.trim().toLowerCase();
    return !q || u.email.includes(q) || (u.name ?? "").toLowerCase().includes(q);
  });

  const update = async (u: CrmStaffRecord, patch: { role?: string; isActive?: boolean }, done: string) => {
    setBusy(u.email);
    try {
      await api("/api/crm/people", "POST", { action: "update", email: u.email, ...patch });
      toast.success(done);
      await qc.invalidateQueries({ queryKey: QUERY_KEY });
      refreshMe();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save");
    } finally {
      setBusy(null);
    }
  };

  return (
    <>
      <div className="flex flex-col gap-3 bg-crm-cream/50 px-5 py-4 sm:flex-row sm:items-center sm:px-6">
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-crm-muted" aria-hidden />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search name or email…"
            className={`${inputClass} pl-9`}
          />
        </div>
        <select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)} className={`${inputClass} sm:w-48`} aria-label="Filter by role">
          <option value="">All roles</option>
          {roles.map((r) => (
            <option key={r.key} value={r.key}>
              {r.label} ({r.user_count ?? 0})
            </option>
          ))}
        </select>
        <button
          onClick={() => setAdding(true)}
          disabled={roles.length === 0}
          className="inline-flex h-10 items-center justify-center gap-2 rounded-crm bg-crm-red px-4 text-sm font-semibold text-white transition-colors hover:bg-crm-red-hover disabled:opacity-50 sm:ml-auto"
        >
          <UserPlus className="h-4 w-4" aria-hidden />
          Add person
        </button>
      </div>

      <div className="crm-scroll overflow-x-auto border-t border-crm-line">
        <table className="min-w-full border-collapse text-sm">
          <thead>
            <tr className="bg-crm-cream">
              {["Person", "Role", "Status", "Last login", ""].map((h, i, arr) => (
                <th
                  key={h || "actions"}
                  scope="col"
                  className={`whitespace-nowrap border-b border-crm-line px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-crm-muted ${
                    i === arr.length - 1 ? "text-right" : ""
                  }`}
                >
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-crm-line">
            {loading ? (
              <TableRowsSkeleton rows={5} columns={5} widths={[200, 140, 80, 130, 90]} />
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-14 text-center text-sm text-crm-muted">
                  {users.length === 0 ? "No staff yet. Add the first person." : "Nobody matches this search."}
                </td>
              </tr>
            ) : (
              filtered.map((u) => {
                const locked = Boolean(u.isSuperAdmin);
                const saving = busy === u.email;
                return (
                  <tr key={u.id} className={`align-middle ${u.is_active ? "" : "bg-crm-cream/40"}`}>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2 font-semibold text-crm-ink">
                        {u.name || u.email.split("@")[0]}
                        {locked && (
                          <span className="inline-flex items-center gap-1 rounded-crm border border-crm-red/30 bg-crm-red-soft px-1.5 py-0.5 text-[10px] font-semibold text-crm-red-deep">
                            <ShieldCheck className="h-3 w-3" aria-hidden />
                            Super admin
                          </span>
                        )}
                      </div>
                      <div className="mt-0.5 text-[11px] text-crm-muted">{u.email}</div>
                    </td>
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2">
                        <select
                          value={u.role}
                          disabled={saving}
                          onChange={(e) =>
                            update(u, { role: e.target.value }, `${u.email} is now ${roleLabel.get(e.target.value) ?? e.target.value}`)
                          }
                          className="h-9 rounded-crm border border-crm-line bg-crm-surface px-2.5 text-xs font-medium text-crm-ink focus:border-crm-ink focus:outline-none disabled:opacity-60"
                          aria-label={`Role for ${u.email}`}
                        >
                          {roles.map((r) => (
                            <option key={r.key} value={r.key}>
                              {r.label}
                            </option>
                          ))}
                        </select>
                        {saving && <LoaderCircle className="h-4 w-4 animate-spin text-crm-muted" aria-label="Saving" />}
                      </div>
                    </td>
                    <td className="px-4 py-3.5">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={u.is_active}
                        disabled={locked || saving}
                        onClick={() =>
                          update(u, { isActive: !u.is_active }, u.is_active ? `${u.email} deactivated` : `${u.email} activated`)
                        }
                        className="inline-flex items-center gap-2 text-xs font-medium disabled:cursor-not-allowed"
                        title={locked ? "The super admin is always active" : u.is_active ? "Deactivate (blocks sign-in)" : "Activate"}
                      >
                        <span className={`relative h-5 w-9 rounded-full transition-colors ${u.is_active ? "bg-emerald-500" : "bg-crm-line-strong"}`}>
                          <span
                            className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-all ${u.is_active ? "left-[18px]" : "left-0.5"}`}
                          />
                        </span>
                        <span className={u.is_active ? "text-emerald-700" : "text-crm-muted"}>{u.is_active ? "Active" : "Inactive"}</span>
                      </button>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3.5 text-xs tabular-nums text-crm-ink-soft">{formatDate(u.last_login)}</td>
                    <td className="px-4 py-3.5">
                      <div className="flex justify-end gap-1.5">
                        <button
                          onClick={() => setResetFor(u)}
                          className="inline-flex h-8 items-center gap-1.5 rounded-crm border border-crm-line bg-crm-surface px-2.5 text-xs font-medium text-crm-ink-soft transition-colors hover:border-crm-ink hover:text-crm-ink"
                          title="Set a new password"
                        >
                          <KeyRound className="h-3.5 w-3.5" aria-hidden />
                          Password
                        </button>
                        {!locked && (
                          <button
                            onClick={() => setRemoveFor(u)}
                            className="inline-flex h-8 w-8 items-center justify-center rounded-crm border border-crm-line bg-crm-surface text-crm-ink-soft transition-colors hover:border-crm-red hover:text-crm-red"
                            title="Remove CRM access"
                            aria-label={`Remove CRM access for ${u.email}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {adding && <AddPersonModal roles={roles} onClose={() => setAdding(false)} />}
      {resetFor && <ResetPasswordModal person={resetFor} onClose={() => setResetFor(null)} />}
      {removeFor && (
        <ConfirmModal
          title="Remove CRM access?"
          body={
            <>
              <b>{removeFor.email}</b> won&apos;t be able to sign in to the CRM. Their website account and the leads they worked on
              are kept.
            </>
          }
          confirmLabel="Remove access"
          onClose={() => setRemoveFor(null)}
          onConfirm={async () => {
            await api("/api/crm/people", "POST", { action: "remove", email: removeFor.email });
            toast.success(`Removed CRM access for ${removeFor.email}`);
            await qc.invalidateQueries({ queryKey: QUERY_KEY });
          }}
        />
      )}
    </>
  );
}

// ── Roles tab ─────────────────────────────────────────────────────────────────

function RolesTab({ roles, loading }: { roles: CrmRoleRecord[]; loading: boolean }) {
  const qc = useQueryClient();
  const refreshMe = useInvalidateCrmAccess();
  const [saving, setSaving] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [deleting, setDeleting] = useState<CrmRoleRecord | null>(null);

  const setLevel = async (role: CrmRoleRecord, module: CrmModule, level: PermissionLevel) => {
    const next: PermissionMap = { ...role.permissions, [module]: level };
    const cell = `${role.key}:${module}`;
    setSaving(cell);
    qc.setQueryData<PeopleResponse>(QUERY_KEY, (old) =>
      old?.roles ? { ...old, roles: old.roles.map((r) => (r.key === role.key ? { ...r, permissions: next } : r)) } : old
    );
    try {
      await api("/api/crm/people/roles", "PATCH", { key: role.key, permissions: next });
      const modLabel = CRM_MODULES.find((m) => m.id === module)?.label;
      const lvlLabel = PERMISSION_OPTIONS.find((o) => o.value === level)?.label;
      toast.success(`${role.label}: ${modLabel} → ${lvlLabel}`);
      refreshMe();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't save");
    } finally {
      setSaving(null);
      qc.invalidateQueries({ queryKey: QUERY_KEY });
    }
  };

  return (
    <>
      <div className="flex flex-col gap-3 bg-crm-cream/50 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex flex-wrap gap-2 text-[11px]">
          {PERMISSION_OPTIONS.map((o) => (
            <span key={o.value} className={`inline-flex items-center gap-1.5 rounded-crm border px-2 py-1 font-medium ${LEVEL_TONE[o.value]}`}>
              <b>{o.label}</b>
              <span className="opacity-80">· {o.description}</span>
            </span>
          ))}
        </div>
        <button
          onClick={() => setCreating(true)}
          className="inline-flex h-10 items-center justify-center gap-2 rounded-crm bg-crm-red px-4 text-sm font-semibold text-white transition-colors hover:bg-crm-red-hover"
        >
          <Plus className="h-4 w-4" aria-hidden />
          Create role
        </button>
      </div>

      <div className="crm-scroll overflow-x-auto border-t border-crm-line">
        <table className="min-w-full border-collapse text-sm">
          <thead>
            <tr className="bg-crm-cream">
              <th scope="col" className="whitespace-nowrap border-b border-crm-line px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-crm-muted">
                Role
              </th>
              {CRM_MODULES.map((m) => (
                <th key={m.id} scope="col" className="whitespace-nowrap border-b border-crm-line px-4 py-3 text-left text-[11px] font-semibold uppercase tracking-[0.12em] text-crm-muted">
                  {m.label}
                </th>
              ))}
              <th scope="col" className="border-b border-crm-line px-4 py-3" aria-label="Actions" />
            </tr>
          </thead>
          <tbody className="divide-y divide-crm-line">
            {loading ? (
              <TableRowsSkeleton rows={6} columns={CRM_MODULES.length + 2} widths={[180, 120, 120, 120, 120, 40]} />
            ) : (
              roles.map((r) => {
                const locked = r.key === FULL_ACCESS_ROLE;
                return (
                  <tr key={r.key} className="align-middle">
                    <td className="px-4 py-3.5">
                      <div className="flex items-center gap-2 font-semibold text-crm-ink">
                        {r.label}
                        {r.is_system && (
                          <span className="rounded-crm bg-crm-cream-deep px-1.5 py-0.5 text-[10px] font-semibold text-crm-muted">Built-in</span>
                        )}
                      </div>
                      <div className="mt-0.5 font-mono text-[11px] text-crm-muted">
                        {r.key} · {r.user_count ?? 0} {r.user_count === 1 ? "person" : "people"}
                      </div>
                      {r.description && <div className="mt-0.5 max-w-[240px] truncate text-[11px] text-crm-muted" title={r.description}>{r.description}</div>}
                    </td>
                    {CRM_MODULES.map((m) => {
                      const lvl = r.permissions[m.id];
                      const cellSaving = saving === `${r.key}:${m.id}`;
                      return (
                        <td key={m.id} className="px-4 py-3.5">
                          {locked ? (
                            <span className={`inline-flex items-center gap-1 rounded-crm border px-2 py-1.5 text-xs font-semibold ${LEVEL_TONE.write}`}>
                              <Lock className="h-3 w-3" aria-hidden />
                              Full access
                            </span>
                          ) : (
                            <div className="flex items-center gap-1.5">
                              <select
                                value={lvl}
                                disabled={cellSaving}
                                onChange={(e) => setLevel(r, m.id, e.target.value as PermissionLevel)}
                                aria-label={`${r.label} – ${m.label}`}
                                className={`h-9 rounded-crm border px-2 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-crm-ink/10 disabled:opacity-70 ${LEVEL_TONE[lvl]}`}
                              >
                                {PERMISSION_OPTIONS.map((o) => (
                                  <option key={o.value} value={o.value} className="bg-crm-surface text-crm-ink">
                                    {o.label}
                                  </option>
                                ))}
                              </select>
                              {cellSaving && <LoaderCircle className="h-3.5 w-3.5 animate-spin text-crm-muted" aria-label="Saving" />}
                            </div>
                          )}
                        </td>
                      );
                    })}
                    <td className="px-4 py-3.5 text-right">
                      {!r.is_system && (
                        <button
                          onClick={() => setDeleting(r)}
                          className="inline-flex h-8 w-8 items-center justify-center rounded-crm border border-crm-line bg-crm-surface text-crm-ink-soft transition-colors hover:border-crm-red hover:text-crm-red"
                          title={r.user_count ? "Move everyone off this role before deleting it" : "Delete role"}
                          aria-label={`Delete role ${r.label}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" aria-hidden />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      <p className="border-t border-crm-line px-5 py-3 text-[11px] text-crm-muted sm:px-6">
        Changes apply within a minute, without anyone logging out. People is only visible to the super admin, whatever the role.
      </p>

      {creating && <CreateRoleModal onClose={() => setCreating(false)} />}
      {deleting && (
        <ConfirmModal
          title={`Delete role "${deleting.label}"?`}
          body={
            deleting.user_count
              ? `${deleting.user_count} ${deleting.user_count === 1 ? "person has" : "people have"} this role. Move them to another role first.`
              : "This can't be undone."
          }
          confirmLabel="Delete role"
          disabled={Boolean(deleting.user_count)}
          onClose={() => setDeleting(null)}
          onConfirm={async () => {
            await api(`/api/crm/people/roles?key=${encodeURIComponent(deleting.key)}`, "DELETE");
            toast.success(`Deleted role ${deleting.label}`);
            await qc.invalidateQueries({ queryKey: QUERY_KEY });
          }}
        />
      )}
    </>
  );
}

// ── Modals ────────────────────────────────────────────────────────────────────

function Modal({ title, subtitle, onClose, busy, children }: { title: string; subtitle?: string; onClose: () => void; busy?: boolean; children: React.ReactNode }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && !busy && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, busy]);
  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center bg-crm-scrim/40 backdrop-blur-[1px] sm:items-center sm:p-4"
      onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}
    >
      <div role="dialog" aria-modal="true" aria-label={title} className="crm-scroll max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-crm border border-crm-line bg-crm-surface shadow-[0_24px_48px_-12px_rgba(31,27,24,0.35)] sm:rounded-crm">
        <div className="h-1.5 bg-crm-red" aria-hidden />
        <div className="flex items-start justify-between border-b border-crm-line px-5 py-4 sm:px-6">
          <div>
            <h2 className="text-xl text-crm-ink">{title}</h2>
            {subtitle && <p className="mt-0.5 text-xs text-crm-muted">{subtitle}</p>}
          </div>
          <button onClick={onClose} disabled={busy} className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-crm text-crm-muted hover:bg-crm-cream-deep hover:text-crm-ink" aria-label="Close">
            <X className="h-[18px] w-[18px]" aria-hidden />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Field({ label, hint, htmlFor, children }: { label: string; hint?: string; htmlFor?: string; children: React.ReactNode }) {
  return (
    <div>
      <label htmlFor={htmlFor} className="mb-1.5 block text-sm font-medium text-crm-ink">
        {label}
      </label>
      {children}
      {hint && <p className="mt-1.5 text-xs text-crm-muted">{hint}</p>}
    </div>
  );
}

function FormFooter({ busy, label, onCancel, error }: { busy: boolean; label: string; onCancel: () => void; error: string | null }) {
  return (
    <>
      {error && (
        <div role="alert" className="flex items-start gap-2.5 rounded-crm border border-crm-red/30 bg-crm-red-soft px-3 py-2.5 text-sm text-crm-red-deep">
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
          {error}
        </div>
      )}
      <div className="flex justify-end gap-2 border-t border-crm-line pt-4">
        <button type="button" onClick={onCancel} disabled={busy} className="inline-flex h-10 items-center rounded-crm border border-crm-line bg-crm-surface px-4 text-sm font-medium text-crm-ink hover:border-crm-ink">
          Cancel
        </button>
        <button type="submit" disabled={busy} className="inline-flex h-10 items-center gap-2 rounded-crm bg-crm-red px-4 text-sm font-semibold text-white transition-colors hover:bg-crm-red-hover disabled:opacity-60">
          {busy && <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden />}
          {label}
        </button>
      </div>
    </>
  );
}

function AddPersonModal({ roles, onClose }: { roles: CrmRoleRecord[]; onClose: () => void }) {
  const qc = useQueryClient();
  const [form, setForm] = useState({ email: "", name: "", role: roles.find((r) => r.key !== FULL_ACCESS_ROLE)?.key ?? roles[0]?.key ?? "", password: "" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => first.current?.focus(), []);
  const selected = roles.find((r) => r.key === form.role);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email.trim())) return setError("Enter a valid email.");
    if (form.password && form.password.length < 8) return setError("Password must be at least 8 characters.");
    setBusy(true);
    try {
      await api("/api/crm/people", "POST", { action: "create", ...form, email: form.email.trim() });
      toast.success(`${form.email.trim()} added as ${selected?.label ?? form.role}`);
      await qc.invalidateQueries({ queryKey: QUERY_KEY });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't add this person");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Add person" subtitle="They sign in at /crm with this email and password." onClose={onClose} busy={busy}>
      <form onSubmit={submit} noValidate className="space-y-5 p-5 sm:p-6">
        <Field label="Email" htmlFor="p-email">
          <input id="p-email" ref={first} type="email" autoComplete="off" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} placeholder="name@bhookr.com" className={inputClass} />
        </Field>
        <Field label="Name (optional)" htmlFor="p-name">
          <input id="p-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Priya Sharma" className={inputClass} />
        </Field>
        <Field label="Role" htmlFor="p-role">
          <select id="p-role" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} className={inputClass}>
            {roles.map((r) => (
              <option key={r.key} value={r.key}>
                {r.label}
              </option>
            ))}
          </select>
          {selected && (
            <div className="mt-2 flex flex-wrap gap-1.5">
              {CRM_MODULES.map((m) => {
                const lvl = selected.key === FULL_ACCESS_ROLE ? "write" : selected.permissions[m.id];
                return (
                  <span key={m.id} className={`rounded-crm border px-1.5 py-0.5 text-[10px] font-semibold ${LEVEL_TONE[lvl]}`}>
                    {m.label}: {PERMISSION_OPTIONS.find((o) => o.value === lvl)?.label}
                  </span>
                );
              })}
            </div>
          )}
        </Field>
        <Field label="Password" htmlFor="p-pass" hint="At least 8 characters. Leave empty if this email already has a Bhookr account; they keep their current password.">
          <input id="p-pass" type="text" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className={inputClass} />
        </Field>
        <FormFooter busy={busy} label="Add person" onCancel={onClose} error={error} />
      </form>
    </Modal>
  );
}

function ResetPasswordModal({ person, onClose }: { person: CrmStaffRecord; onClose: () => void }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password.length < 8) return setError("Password must be at least 8 characters.");
    setBusy(true);
    try {
      await api("/api/crm/people", "POST", { action: "reset-password", email: person.email, password });
      toast.success(`New password set for ${person.email}`);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't set the password");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal title="Set a new password" subtitle={person.email} onClose={onClose} busy={busy}>
      <form onSubmit={submit} noValidate className="space-y-5 p-5 sm:p-6">
        <Field label="New password" htmlFor="r-pass" hint="At least 8 characters. Share it with them privately.">
          <input id="r-pass" type="text" autoComplete="new-password" autoFocus value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} />
        </Field>
        <FormFooter busy={busy} label="Set password" onCancel={onClose} error={error} />
      </form>
    </Modal>
  );
}

function CreateRoleModal({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const [label, setLabel] = useState("");
  const [description, setDescription] = useState("");
  const [permissions, setPermissions] = useState<PermissionMap>({ ...NO_PERMISSIONS });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const key = roleKeyFromLabel(label);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (label.trim().length < 2) return setError("Enter a role name, e.g. Sales Admin.");
    setBusy(true);
    try {
      await api("/api/crm/people/roles", "POST", { label: label.trim(), description, permissions });
      toast.success(`Role ${label.trim()} created`);
      await qc.invalidateQueries({ queryKey: QUERY_KEY });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't create the role");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal title="Create role" subtitle="Pick what this role can see and update." onClose={onClose} busy={busy}>
      <form onSubmit={submit} noValidate className="space-y-5 p-5 sm:p-6">
        <Field label="Role name" htmlFor="role-label" hint={key ? `Saved as ${key}` : "e.g. Sales Admin, Marketing Admin"}>
          <input id="role-label" autoFocus value={label} onChange={(e) => setLabel(e.target.value)} maxLength={60} placeholder="Sales Admin" className={inputClass} />
        </Field>
        <Field label="Description (optional)" htmlFor="role-desc">
          <input id="role-desc" value={description} onChange={(e) => setDescription(e.target.value)} maxLength={200} placeholder="What this role is for" className={inputClass} />
        </Field>
        <div>
          <p className="mb-2 text-sm font-medium text-crm-ink">Access</p>
          <div className="divide-y divide-crm-line rounded-crm border border-crm-line">
            {CRM_MODULES.map((m) => (
              <div key={m.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                <span className="text-sm text-crm-ink">{m.label}</span>
                <div className="inline-flex overflow-hidden rounded-crm border border-crm-line" role="radiogroup" aria-label={m.label}>
                  {PERMISSION_OPTIONS.map((o) => (
                    <button
                      key={o.value}
                      type="button"
                      role="radio"
                      aria-checked={permissions[m.id] === o.value}
                      onClick={() => setPermissions((p) => ({ ...p, [m.id]: o.value }))}
                      className={`px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                        permissions[m.id] === o.value ? "bg-crm-solid text-white" : "bg-crm-surface text-crm-ink-soft hover:text-crm-ink"
                      }`}
                    >
                      {o.label}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>
        <FormFooter busy={busy} label="Create role" onCancel={onClose} error={error} />
      </form>
    </Modal>
  );
}

function ConfirmModal({
  title,
  body,
  confirmLabel,
  disabled,
  onClose,
  onConfirm,
}: {
  title: string;
  body: React.ReactNode;
  confirmLabel: string;
  disabled?: boolean;
  onClose: () => void;
  onConfirm: () => Promise<void>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Modal title={title} onClose={onClose} busy={busy}>
      <div className="space-y-5 p-5 sm:p-6">
        <p className="text-sm text-crm-ink-soft">{body}</p>
        {error && (
          <div role="alert" className="flex items-start gap-2.5 rounded-crm border border-crm-red/30 bg-crm-red-soft px-3 py-2.5 text-sm text-crm-red-deep">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />
            {error}
          </div>
        )}
        <div className="flex justify-end gap-2 border-t border-crm-line pt-4">
          <button onClick={onClose} disabled={busy} className="inline-flex h-10 items-center rounded-crm border border-crm-line bg-crm-surface px-4 text-sm font-medium text-crm-ink hover:border-crm-ink">
            Cancel
          </button>
          <button
            disabled={busy || disabled}
            onClick={async () => {
              setBusy(true);
              setError(null);
              try {
                await onConfirm();
                onClose();
              } catch (e) {
                setError(e instanceof Error ? e.message : "Something went wrong");
              } finally {
                setBusy(false);
              }
            }}
            className="inline-flex h-10 items-center gap-2 rounded-crm bg-crm-red px-4 text-sm font-semibold text-white transition-colors hover:bg-crm-red-hover disabled:opacity-50"
          >
            {busy && <LoaderCircle className="h-4 w-4 animate-spin" aria-hidden />}
            {confirmLabel}
          </button>
        </div>
      </div>
    </Modal>
  );
}
