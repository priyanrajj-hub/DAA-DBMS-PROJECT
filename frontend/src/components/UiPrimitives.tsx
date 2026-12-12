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
      className={`rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-[#111113] ${className}`}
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
}: {
  label: string;
  value: string | number;
  subtext?: string;
  icon?: React.ReactNode;
  accent?: string;
}) {
  return (
    <Card className="p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-zinc-500 dark:text-zinc-400">{label}</p>
          <p className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums text-zinc-950 dark:text-zinc-50">
            {value}
          </p>
          {subtext && (
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">{subtext}</p>
          )}
        </div>
        {icon && (
          <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-2 text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-400">
            {icon}
          </div>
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
    slate: "bg-zinc-100 text-zinc-700 border-zinc-200 dark:bg-zinc-800/80 dark:text-zinc-300 dark:border-zinc-700",
    indigo: "bg-zinc-900 text-white border-zinc-900 dark:bg-zinc-100 dark:text-zinc-900 dark:border-zinc-100",
    emerald: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800/70",
    amber: "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800/70",
    rose: "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/60 dark:text-rose-300 dark:border-rose-800/70",
    cyan: "bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/60 dark:text-sky-300 dark:border-sky-800/70",
  };
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium ${toneStyles[tone]} ${className}`}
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
            className={`h-2 w-2 rounded-full transition-colors duration-200 ${
              isFilled
                ? highlight
                  ? "bg-sky-600 dark:bg-sky-400"
                  : "bg-emerald-600 dark:bg-emerald-400"
                : "border border-zinc-300 bg-transparent dark:border-zinc-600"
            }`}
          />
        );
      })}
      {capacity > maxShow && (
        <span className="text-[10px] font-mono text-zinc-400">+{capacity - maxShow}</span>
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
      className="inline-flex rounded-lg border border-zinc-200 bg-zinc-100/80 p-0.5 dark:border-zinc-800 dark:bg-zinc-900"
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
            className={`rounded-md px-3 py-1 text-xs font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-500 ${
              active
                ? "bg-white text-zinc-950 shadow-2xs dark:bg-zinc-800 dark:text-white"
                : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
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
      className="rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-900 transition focus:border-zinc-400 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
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
    <div className="flex min-h-[260px] flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-zinc-200 p-8 text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
      <Loader2 className="h-6 w-6 animate-spin text-zinc-600 dark:text-zinc-300" />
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
      className="flex flex-col items-center justify-center gap-3 rounded-xl border border-rose-200 bg-rose-50/70 p-8 text-center dark:border-rose-900/50 dark:bg-rose-950/20"
    >
      <AlertCircle className="h-7 w-7 text-rose-600 dark:text-rose-400" />
      <div>
        <p className="text-sm font-semibold text-rose-700 dark:text-rose-300">Unable to load view</p>
        <p className="mt-1 max-w-md text-xs text-zinc-600 dark:text-zinc-400">{message}</p>
      </div>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="rounded-lg bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900"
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
    <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-zinc-200 p-8 text-center dark:border-zinc-800">
      <Inbox className="h-6 w-6 text-zinc-400" />
      <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">{title}</p>
      {description && (
        <p className="max-w-md text-xs text-zinc-500 dark:text-zinc-400">{description}</p>
      )}
    </div>
  );
}
