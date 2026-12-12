import React from "react";
import { AlertCircle, Inbox, Loader2 } from "lucide-react";
import { ALGORITHMS, CATEGORIES, type AlgorithmName, type CategoryKind } from "../types/api";

export function Card({
  children,
  className = "",
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-2xl border border-slate-200/90 bg-white/95 shadow-[0_8px_30px_rgb(15,23,42,0.06)] backdrop-blur-md transition-all duration-200 dark:border-slate-800/80 dark:bg-[#0f1624]/90 dark:shadow-[0_12px_32px_rgba(2,6,23,0.45)] ${className}`}
    >
      {children}
    </div>
  );
}

export function KpiCard({
  label,
  value,
  subtext,
  icon,
  accent = "indigo",
}: {
  label: string;
  value: string | number;
  subtext?: string;
  icon?: React.ReactNode;
  accent?: "indigo" | "emerald" | "cyan" | "amber" | "rose";
}) {
  const accentMap = {
    indigo: "bg-indigo-500/10 text-indigo-600 dark:text-indigo-400 border-indigo-500/20",
    emerald: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border-emerald-500/20",
    cyan: "bg-cyan-500/10 text-cyan-600 dark:text-cyan-400 border-cyan-500/20",
    amber: "bg-amber-500/10 text-amber-600 dark:text-amber-400 border-amber-500/20",
    rose: "bg-rose-500/10 text-rose-600 dark:text-rose-400 border-rose-500/20",
  };
  return (
    <Card className="p-4 sm:p-5 hover:-translate-y-0.5 hover:border-indigo-500/35">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-slate-500 dark:text-slate-400">
            {label}
          </p>
          <p className="mt-1.5 text-2xl font-bold tracking-tight tabular-nums text-slate-900 dark:text-white">
            {value}
          </p>
          {subtext && (
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">{subtext}</p>
          )}
        </div>
        {icon && (
          <div className={`rounded-xl border p-2.5 ${accentMap[accent]}`}>{icon}</div>
        )}
      </div>
    </Card>
  );
}

export function Badge({
  children,
  tone = "slate",
  className = "",
}: {
  children: React.ReactNode;
  tone?: "slate" | "indigo" | "emerald" | "amber" | "rose" | "cyan";
  className?: string;
}) {
  const toneStyles = {
    slate: "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800/80 dark:text-slate-300 dark:border-slate-700",
    indigo: "bg-indigo-500/10 text-indigo-700 border-indigo-500/25 dark:text-indigo-300",
    emerald: "bg-emerald-500/10 text-emerald-700 border-emerald-500/25 dark:text-emerald-300",
    amber: "bg-amber-500/10 text-amber-700 border-amber-500/25 dark:text-amber-300",
    rose: "bg-rose-500/10 text-rose-700 border-rose-500/25 dark:text-rose-300",
    cyan: "bg-cyan-500/10 text-cyan-700 border-cyan-500/25 dark:text-cyan-300",
  };
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium ${toneStyles[tone]} ${className}`}
    >
      {children}
    </span>
  );
}

export function SeatDots({
  filled,
  capacity,
  highlight = false,
}: {
  filled: number;
  capacity: number;
  highlight?: boolean;
}) {
  const maxShow = Math.min(capacity, 10);
  return (
    <div className="inline-flex items-center gap-1" title={`${filled}/${capacity} seats filled`}>
      {Array.from({ length: maxShow }).map((_, i) => {
        const isFilled = i < filled;
        return (
          <span
            key={i}
            className={`h-2.5 w-2.5 rounded-full transition-all duration-300 ${
              isFilled
                ? highlight
                  ? "bg-cyan-400 shadow-[0_0_6px_rgba(34,211,238,0.8)]"
                  : "bg-emerald-500 dark:bg-emerald-400"
                : "border border-slate-300 bg-transparent dark:border-slate-600"
            }`}
          />
        );
      })}
      {capacity > maxShow && (
        <span className="text-[10px] font-mono text-slate-400">+{capacity - maxShow}</span>
      )}
    </div>
  );
}

export function CategorySwitch({
  value,
  onChange,
}: {
  value: CategoryKind;
  onChange: (kind: CategoryKind) => void;
}) {
  return (
    <div
      role="tablist"
      aria-label="Allocation category"
      className="inline-flex rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-slate-800 dark:bg-slate-900/90"
    >
      {CATEGORIES.map((k) => {
        const active = value === k;
        return (
          <button
            key={k}
            role="tab"
            type="button"
            aria-selected={active}
            onClick={() => onChange(k)}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold tracking-wide transition focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
              active
                ? "bg-white text-indigo-600 shadow-sm dark:bg-indigo-600 dark:text-white"
                : "text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-200"
            }`}
          >
            {k}
          </button>
        );
      })}
    </div>
  );
}

export function AlgorithmSelect({
  value,
  onChange,
  id = "algo-select",
}: {
  value: AlgorithmName;
  onChange: (alg: AlgorithmName) => void;
  id?: string;
}) {
  return (
    <select
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value as AlgorithmName)}
      className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 shadow-sm transition focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/30 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-100"
    >
      {ALGORITHMS.map((a) => (
        <option key={a.id} value={a.id}>
          {a.label} ({a.complexity})
        </option>
      ))}
    </select>
  );
}

export function LoadingState({ label = "Loading AllocIQ data..." }: { label?: string }) {
  return (
    <div className="flex min-h-[260px] flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-slate-200 p-8 text-slate-500 dark:border-slate-800 dark:text-slate-400">
      <Loader2 className="h-7 w-7 animate-spin text-indigo-500" />
      <p className="text-sm font-medium">{label}</p>
    </div>
  );
}

export function ErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-rose-500/30 bg-rose-500/5 p-8 text-center"
    >
      <AlertCircle className="h-8 w-8 text-rose-500" />
      <div>
        <p className="text-sm font-semibold text-rose-600 dark:text-rose-400">Unable to load view</p>
        <p className="mt-1 max-w-md text-xs text-slate-600 dark:text-slate-400">{message}</p>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="rounded-lg bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-rose-500"
        >
          Retry
        </button>
      )}
    </div>
  );
}

export function EmptyState({
  title,
  description,
}: {
  title: string;
  description?: string;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-slate-200 p-8 text-center dark:border-slate-800">
      <Inbox className="h-7 w-7 text-slate-400" />
      <p className="text-sm font-medium text-slate-700 dark:text-slate-300">{title}</p>
      {description && (
        <p className="max-w-md text-xs text-slate-500 dark:text-slate-400">{description}</p>
      )}
    </div>
  );
}
