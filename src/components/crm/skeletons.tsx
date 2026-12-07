"use client";

/**
 * Skeleton loaders for the CRM.
 *
 * Every placeholder uses <Shimmer>: a warm grey block with a soft highlight
 * sweeping across it (`.crm-shimmer` in globals.css, CRM-only). Skeletons take
 * the same space as the real content, so nothing jumps when data arrives.
 */

export function Shimmer({
  className = "",
  style,
}: {
  className?: string;
  style?: React.CSSProperties;
}) {
  return <div aria-hidden className={`crm-shimmer ${className}`} style={style} />;
}

/** Screen-reader text for a loading region (skeleton blocks themselves are hidden). */
function LoadingLabel({ label }: { label: string }) {
  return (
    <span role="status" className="sr-only">
      {label}
    </span>
  );
}

const DEFAULT_COLUMNS = [40, 120, 160, 100, 80, 90, 80];

// ── Table rows (for use inside an existing <tbody>) ───────────────────────────

export function TableRowsSkeleton({
  rows = 6,
  columns,
  widths,
}: {
  rows?: number;
  columns: number;
  /** Width in px per column; repeats when shorter than `columns`. */
  widths?: number[];
}) {
  const w = widths && widths.length > 0 ? widths : [70];
  return (
    <>
      {Array.from({ length: rows }).map((_, r) => (
        <tr key={r} aria-hidden>
          {Array.from({ length: columns }).map((__, c) => (
            <td key={c} className="px-4 py-4">
              <Shimmer className="h-3" style={{ width: w[c % w.length], opacity: 1 - r * 0.06 }} />
            </td>
          ))}
        </tr>
      ))}
    </>
  );
}

// ── Stand-alone table ─────────────────────────────────────────────────────────

export function PipelineTableSkeleton({ rows = 8, widths = DEFAULT_COLUMNS }: { rows?: number; widths?: number[] }) {
  return (
    <div className="overflow-hidden rounded-crm border border-crm-line bg-crm-surface">
      <LoadingLabel label="Loading table" />
      <div className="flex gap-4 border-b border-crm-line bg-crm-cream px-4 py-3">
        {widths.map((w, i) => (
          <Shimmer key={i} className="h-3" style={{ width: w * 0.7 }} />
        ))}
      </div>
      {Array.from({ length: rows }).map((_, rowIdx) => (
        <div key={rowIdx} className="flex items-center gap-4 border-b border-crm-line px-4 py-3.5 last:border-0">
          {widths.map((w, i) => (
            <Shimmer key={i} className="h-3" style={{ width: w, opacity: 1 - rowIdx * 0.06 }} />
          ))}
        </div>
      ))}
    </div>
  );
}

// ── Stat cards ────────────────────────────────────────────────────────────────

export function StatCardSkeleton() {
  return (
    <div className="rounded-crm border border-crm-line bg-crm-surface p-4">
      <Shimmer className="mb-3 h-3 w-24" />
      <Shimmer className="mb-2 h-8 w-16" />
      <Shimmer className="h-2 w-32" />
    </div>
  );
}

const STAT_GRID: Record<number, string> = {
  2: "sm:grid-cols-2",
  3: "sm:grid-cols-3",
  4: "sm:grid-cols-4",
  5: "sm:grid-cols-5",
  6: "sm:grid-cols-6",
};

export function StatCardRowSkeleton({ count = 4 }: { count?: number }) {
  return (
    <div className={`grid grid-cols-2 gap-4 ${STAT_GRID[count] ?? "sm:grid-cols-4"}`}>
      {Array.from({ length: count }).map((_, i) => (
        <StatCardSkeleton key={i} />
      ))}
    </div>
  );
}

// ── Filter bar & header ───────────────────────────────────────────────────────

export function FilterBarSkeleton() {
  return (
    <div className="flex flex-wrap items-center gap-3">
      <Shimmer className="h-9 w-48 rounded-crm" />
      <Shimmer className="h-9 w-36 rounded-crm" />
      <Shimmer className="h-9 w-32 rounded-crm" />
      <div className="ml-auto">
        <Shimmer className="h-9 w-24 rounded-crm" />
      </div>
    </div>
  );
}

export function PageHeaderSkeleton() {
  return (
    <div className="flex items-end justify-between gap-4">
      <div>
        <Shimmer className="mb-2.5 h-3 w-28" />
        <Shimmer className="mb-2 h-7 w-56" />
        <Shimmer className="h-3 w-72 max-w-full" />
      </div>
      <Shimmer className="hidden h-10 w-28 rounded-crm sm:block" />
    </div>
  );
}

/**
 * Thin red bar for a table that is reloading (filter change, refresh, background
 * refetch). Always takes 2px so the table doesn't shift when it appears.
 */
export function LoadingBar({ active, label = "Loading" }: { active: boolean; label?: string }) {
  return active ? (
    <div className="crm-loading-bar" role="progressbar" aria-label={label} aria-busy="true" />
  ) : (
    <div className="h-[2px]" aria-hidden />
  );
}

/** Small inline placeholder, e.g. for a "12 of 340 leads" count while loading. */
export function InlineTextSkeleton({ width = 120 }: { width?: number }) {
  return <Shimmer className="inline-block h-3 align-middle" style={{ width }} />;
}

// ── Whole pages ───────────────────────────────────────────────────────────────

/** Header card + filters + table: matches most CRM list pages. */
export function ListPageSkeleton({ rows = 10, widths }: { rows?: number; widths?: number[] }) {
  return (
    <div className="overflow-hidden rounded-crm border border-crm-line bg-crm-surface">
      <LoadingLabel label="Loading page" />
      <div className="p-5 sm:p-6">
        <PageHeaderSkeleton />
      </div>
      <div className="border-t border-crm-line bg-crm-cream/50 px-5 py-4 sm:px-6">
        <FilterBarSkeleton />
      </div>
      <div className="border-t border-crm-line">
        <div className="flex gap-4 bg-crm-cream px-4 py-3">
          {(widths ?? DEFAULT_COLUMNS).map((w, i) => (
            <Shimmer key={i} className="h-3" style={{ width: w * 0.7 }} />
          ))}
        </div>
        {Array.from({ length: rows }).map((_, r) => (
          <div key={r} className="flex items-center gap-4 border-t border-crm-line px-4 py-3.5">
            {(widths ?? DEFAULT_COLUMNS).map((w, i) => (
              <Shimmer key={i} className="h-3" style={{ width: w, opacity: 1 - r * 0.06 }} />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

export function DashboardSkeleton() {
  return (
    <div className="space-y-6">
      <PageHeaderSkeleton />
      <FilterBarSkeleton />
      <StatCardRowSkeleton count={4} />
      <PipelineTableSkeleton rows={10} />
    </div>
  );
}

/** Lead details: avatar header + info cards. */
export function LeadDetailSkeleton() {
  return (
    <div className="space-y-5">
      <LoadingLabel label="Loading lead" />
      <Shimmer className="h-4 w-32" />
      <div className="overflow-hidden rounded-crm border border-crm-line bg-crm-surface">
        <div className="h-2 bg-crm-cream-deep" />
        <div className="flex flex-col gap-5 p-5 sm:p-7 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex items-start gap-4">
            <Shimmer className="h-14 w-14 shrink-0 rounded-crm" />
            <div className="space-y-3">
              <Shimmer className="h-8 w-56" />
              <div className="flex gap-2">
                <Shimmer className="h-6 w-24 rounded-crm" />
                <Shimmer className="h-6 w-28 rounded-crm" />
              </div>
            </div>
          </div>
          <div className="flex gap-2">
            <Shimmer className="h-10 w-28 rounded-crm" />
            <Shimmer className="h-10 w-28 rounded-crm" />
          </div>
        </div>
      </div>
      <div className="grid gap-5 lg:grid-cols-3">
        {Array.from({ length: 3 }).map((_, i) => (
          <div key={i} className="space-y-3 rounded-crm border border-crm-line bg-crm-surface p-5">
            <Shimmer className="h-4 w-32" />
            {Array.from({ length: 5 }).map((__, j) => (
              <div key={j} className="flex justify-between gap-4">
                <Shimmer className="h-3 w-20" />
                <Shimmer className="h-3" style={{ width: 90 + ((i + j) % 3) * 30 }} />
              </div>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Settings: section cards with labelled rows. */
export function SettingsSkeleton() {
  return (
    <div className="space-y-5">
      <LoadingLabel label="Loading settings" />
      <PageHeaderSkeleton />
      {Array.from({ length: 2 }).map((_, i) => (
        <div key={i} className="space-y-4 rounded-crm border border-crm-line bg-crm-surface p-5 sm:p-6">
          <Shimmer className="h-5 w-44" />
          <Shimmer className="h-3 w-80 max-w-full" />
          <div className="grid gap-3 sm:grid-cols-2">
            {Array.from({ length: 4 }).map((__, j) => (
              <Shimmer key={j} className="h-10 rounded-crm" />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Simple stacked list rows (e.g. a side list). */
export function ListRowsSkeleton({ rows = 5 }: { rows?: number }) {
  return (
    <>
      {Array.from({ length: rows }).map((_, i) => (
        <li key={i} aria-hidden className="space-y-2 px-4 py-3">
          <Shimmer className="h-3" style={{ width: `${70 - (i % 3) * 12}%` }} />
          <Shimmer className="h-2.5 w-1/3" />
        </li>
      ))}
    </>
  );
}

/** A map or chart area. */
export function BlockSkeleton({ className = "h-[420px]" }: { className?: string }) {
  return (
    <div className={`relative overflow-hidden rounded-crm border border-crm-line bg-crm-surface ${className}`}>
      <LoadingLabel label="Loading" />
      <Shimmer className="absolute inset-0 rounded-none" />
    </div>
  );
}
