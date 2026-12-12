import React, { createContext, useCallback, useContext, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";

type ToastKind = "success" | "error" | "info";

interface ToastItem {
  id: number;
  kind: ToastKind;
  title: string;
  message?: string;
}

interface ToastContextValue {
  pushToast: (kind: ToastKind, title: string, message?: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const pushToast = useCallback(
    (kind: ToastKind, title: string, message?: string) => {
      const id = Date.now() + Math.floor(Math.random() * 1000);
      setToasts((prev) => [...prev, { id, kind, title, message }]);
      window.setTimeout(() => {
        dismiss(id);
      }, kind === "error" ? 7000 : 2800);
    },
    [dismiss]
  );

  return (
    <ToastContext.Provider value={{ pushToast }}>
      {children}
      <div
        role="region"
        aria-label="Notifications"
        className="fixed bottom-4 right-4 z-50 flex w-full max-w-md flex-col gap-2 px-4 sm:px-0 no-print"
      >
        {toasts.map((t) => {
          const styles =
            t.kind === "error"
              ? "border-rose-500/40 bg-rose-950/95 text-rose-50 dark:bg-rose-950/95"
              : t.kind === "success"
                ? "border-emerald-500/40 bg-emerald-950/95 text-emerald-50"
                : "border-sky-500/40 bg-slate-900/95 text-slate-50";
          const Icon =
            t.kind === "error" ? AlertTriangle : t.kind === "success" ? CheckCircle2 : Info;
          const iconColor =
            t.kind === "error"
              ? "text-rose-400"
              : t.kind === "success"
                ? "text-emerald-400"
                : "text-sky-400";

          return (
            <div
              key={t.id}
              role="alert"
              className={`flex items-start gap-3 rounded-xl border p-3.5 shadow-xl backdrop-blur ${styles}`}
            >
              <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${iconColor}`} />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold">{t.title}</div>
                {t.message && (
                  <p className="mt-0.5 text-xs leading-relaxed opacity-90">{t.message}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => dismiss(t.id)}
                aria-label="Dismiss notification"
                className="rounded-lg p-1 opacity-70 transition hover:bg-white/10 hover:opacity-100"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within ToastProvider");
  return ctx;
}
