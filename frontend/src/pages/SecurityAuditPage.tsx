import React, { useCallback, useEffect, useState } from "react";
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Download,
  History,
  Info,
  KeyRound,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Unlock,
} from "lucide-react";
import { api, downloadAuthenticatedFile, isAuthHttpError } from "../api/client";
import { useToast } from "../components/Toast";
import { Badge, Card, ErrorState, LoadingState } from "../components/UiPrimitives";
import type { AuditLogResponse, ReadinessResponse, SecurityStatus } from "../types/api";

export function SecurityAuditPage({
  onSecurityChanged,
  onOpenAuth,
}: {
  onSecurityChanged?: (status: SecurityStatus) => void;
  onOpenAuth?: () => void;
}) {
  const { pushToast } = useToast();
  const [readiness, setReadiness] = useState<ReadinessResponse | null>(null);
  const [audit, setAudit] = useState<AuditLogResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [authBlocked, setAuthBlocked] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [pinInput, setPinInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionFilter, setActionFilter] = useState("");

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    setAuthBlocked(false);
    try {
      const [rd, al, st] = await Promise.all([
        api.getReadiness(),
        api.getAuditLog(),
        api.getSecurityStatus(),
      ]);
      setReadiness(rd);
      setAudit(al);
      onSecurityChanged?.(st);
    } catch (err) {
      if (isAuthHttpError(err)) {
        setAuthBlocked(true);
        setError(err instanceof Error ? err.message : "Admin sign-in required.");
      } else {
        setError(err instanceof Error ? err.message : "Failed to load Security & Audit Center");
      }
    } finally {
      setLoading(false);
    }
  }, [onSecurityChanged]);

  const handleDownload = async (url: string, fallback: string) => {
    try {
      await downloadAuthenticatedFile(url, fallback);
    } catch (err) {
      pushToast("error", "Download Failed", err instanceof Error ? err.message : "Could not download file.");
    }
  };

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleEnableLock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (pinInput.trim().length < 4) {
      pushToast("error", "PIN Too Short", "Use at least 4 characters for Coordinator PIN.");
      return;
    }
    setBusy(true);
    try {
      const res = await api.enableOfficerLock(pinInput.trim());
      setPinInput("");
      pushToast(
        "success",
        "Officer Lock Enabled",
        "Database mutations now require your scrypt-hashed Officer PIN."
      );
      onSecurityChanged?.(res);
      await loadAll();
    } catch (err) {
      pushToast("error", "Enable Failed", err instanceof Error ? err.message : "Could not enable lock");
    } finally {
      setBusy(false);
    }
  };

  const handleUnlock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pinInput.trim()) return;
    setBusy(true);
    try {
      const res = await api.unlockOfficer(pinInput.trim());
      setPinInput("");
      pushToast("success", "Officer Session Unlocked", "Admin edits and ETL loads are authorized.");
      onSecurityChanged?.(res);
      await loadAll();
    } catch (err) {
      pushToast("error", "Unlock Rejected", err instanceof Error ? err.message : "Invalid Coordinator PIN");
      await loadAll();
    } finally {
      setBusy(false);
    }
  };

  const handleLockNow = async () => {
    setBusy(true);
    try {
      const res = await api.lockOfficer();
      pushToast("info", "Read-Only Mode Active", "Admin mutations locked until PIN is re-entered.");
      onSecurityChanged?.(res);
      await loadAll();
    } catch (err) {
      pushToast("error", "Lock Failed", err instanceof Error ? err.message : "Failed to lock");
    } finally {
      setBusy(false);
    }
  };

  const handleDisableLock = async () => {
    setBusy(true);
    try {
      const res = await api.disableOfficerLock();
      pushToast("info", "Officer Lock Disabled", "Workspace returned to open campus mode.");
      onSecurityChanged?.(res);
      await loadAll();
    } catch (err) {
      pushToast("error", "Disable Failed", err instanceof Error ? err.message : "Unlock first");
    } finally {
      setBusy(false);
    }
  };

  if (loading && !readiness) return <LoadingState label="Auditing database triggers, locks, and compliance logs..." />;
  if (authBlocked) {
    return (
      <Card className="p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-5 w-5 text-amber-600 dark:text-amber-400" />
            <div>
              <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                Admin Sign-In Required for Security &amp; Audit Logs
              </h2>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                Operational audit logs, PIN lock controls, and drive snapshots are restricted to verified administrators.
              </p>
            </div>
          </div>
          {onOpenAuth && (
            <button
              type="button"
              onClick={onOpenAuth}
              className="rounded-lg bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900"
            >
              Sign in via Career Hub
            </button>
          )}
        </div>
      </Card>
    );
  }
  if (error || !readiness || !audit) return <ErrorState message={error ?? "Missing readiness"} onRetry={loadAll} />;

  const filteredLogs = audit.logs.filter(
    (l) => !actionFilter || l.action === actionFilter
  );

  return (
    <div className="space-y-6">
      {/* Top 2-Col Split: Officer Access Control + Pre-Drive Readiness */}
      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="p-5 lg:col-span-5">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-2 dark:border-zinc-700 dark:bg-zinc-900">
                {readiness.lock_enabled ? (
                  readiness.is_unlocked ? (
                    <Unlock className="h-4 w-4 text-emerald-600" />
                  ) : (
                    <Lock className="h-4 w-4 text-amber-600" />
                  )
                ) : (
                  <ShieldCheck className="h-4 w-4 text-zinc-600 dark:text-zinc-300" />
                )}
              </div>
              <div>
                <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                  Role-Based Officer Access Lock
                </h2>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Protect overrides, ETL uploads, capacity &amp; college settings when sharing with students
                </p>
              </div>
            </div>
            <Badge
              tone={
                readiness.lock_enabled
                  ? readiness.is_unlocked
                    ? "emerald"
                    : "amber"
                  : "slate"
              }
            >
              {readiness.lock_enabled
                ? readiness.is_unlocked
                  ? "Unlocked"
                  : "Locked (Read-Only)"
                : "Open Mode"}
            </Badge>
          </div>

          <div className="mt-4 rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 text-xs dark:border-zinc-800 dark:bg-zinc-900/50">
            {!readiness.lock_enabled ? (
              <form onSubmit={handleEnableLock} className="space-y-3">
                <p className="leading-relaxed text-zinc-600 dark:text-zinc-300">
                  Set a Placement Officer PIN (salted <code className="font-mono">scrypt</code> hash + signed{" "}
                  <code className="font-mono">HttpOnly</code> HMAC session) before sharing AllocIQ with students or department reps.
                </p>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <KeyRound className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-zinc-400" />
                    <input
                      type="password"
                      value={pinInput}
                      onChange={(e) => setPinInput(e.target.value)}
                      placeholder="Set Officer PIN (min 4 chars)"
                      minLength={4}
                      required
                      className="w-full rounded-lg border border-zinc-200 bg-white py-2 pr-3 pl-8 text-xs focus:border-zinc-400 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="rounded-lg bg-zinc-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
                  >
                    Enable Lock
                  </button>
                </div>
              </form>
            ) : !readiness.is_unlocked ? (
              <form onSubmit={handleUnlock} className="space-y-3">
                <p className="leading-relaxed text-amber-900 dark:text-amber-200">
                  Admin mutations are currently blocked (HTTP 403). Dashboard views, Student directory, AI Advisor, and exports remain readable.
                </p>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <KeyRound className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-zinc-400" />
                    <input
                      type="password"
                      value={pinInput}
                      onChange={(e) => setPinInput(e.target.value)}
                      placeholder="Enter Coordinator PIN to unlock..."
                      required
                      className="w-full rounded-lg border border-zinc-200 bg-white py-2 pr-3 pl-8 text-xs focus:border-zinc-400 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={busy}
                    className="rounded-lg bg-zinc-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
                  >
                    Unlock
                  </button>
                </div>
              </form>
            ) : (
              <div className="space-y-3">
                <p className="leading-relaxed text-zinc-600 dark:text-zinc-300">
                  You are authenticated as Placement Officer. Lock the session when leaving a shared podium screen, or turn off PIN protection below.
                </p>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleLockNow}
                    className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900"
                  >
                    <Lock className="h-3.5 w-3.5" />
                    Lock Session (Read-Only)
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleDisableLock}
                    className="rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                  >
                    Turn Off Lock
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200 pt-4 text-xs dark:border-zinc-800">
            <span className="text-zinc-500">University Archival &amp; NAAC Snapshot</span>
            <button
              type="button"
              onClick={() => void handleDownload("/api/export/snapshot.json", "allociq_drive_snapshot.json")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
            >
              <Archive className="h-3.5 w-3.5 text-emerald-600" />
              Download Drive Snapshot JSON
            </button>
          </div>
        </Card>

        <Card className="p-5 lg:col-span-7">
          <div className="mb-3 flex items-center justify-between">
            <div>
              <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                Pre-Drive Safety &amp; Security Readiness Checks
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Automated database integrity, SSRF/CSV guards, and registrar verification status
              </p>
            </div>
            <button
              type="button"
              onClick={() => void loadAll()}
              className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 px-2.5 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300"
            >
              <RefreshCw className="h-3 w-3" /> Refresh
            </button>
          </div>

          <div className="space-y-2">
            {readiness.checks.map((chk) => (
              <div
                key={chk.id}
                className="flex items-start gap-3 rounded-lg border border-zinc-200 bg-zinc-50/60 px-3.5 py-2.5 dark:border-zinc-800 dark:bg-zinc-900/50"
              >
                {chk.status === "pass" ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
                ) : chk.status === "warn" ? (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
                ) : (
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                    {chk.label}
                  </div>
                  <div className="text-[11px] text-zinc-500 dark:text-zinc-400">{chk.detail}</div>
                </div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      {/* Tamper-Evident Audit Log */}
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 px-5 py-3.5 dark:border-zinc-800">
          <div className="flex items-center gap-2">
            <History className="h-4 w-4 text-zinc-600 dark:text-zinc-300" />
            <div>
              <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                Operational Audit Trail ({audit.total} events)
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Every seat override, offer response, capacity change, ETL upload, and lock event is logged
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Filter audit action"
              value={actionFilter}
              onChange={(e) => setActionFilter(e.target.value)}
              className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-900"
            >
              <option value="">All Actions</option>
              {Object.keys(audit.summary).map((act) => (
                <option key={act} value={act}>
                  {act} ({audit.summary[act]})
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => void handleDownload("/api/security/audit-log/csv", "allociq_audit_log.csv")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
            >
              <Download className="h-3.5 w-3.5 text-emerald-600" />
              Export Audit CSV
            </button>
          </div>
        </div>

        <div className="max-h-[380px] overflow-auto">
          {filteredLogs.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-2 p-10 text-center text-xs text-zinc-500">
              <ShieldAlert className="h-6 w-6 text-zinc-400" />
              No administrative actions logged yet. Seat overrides, offer changes, capacity updates, and PIN events appear here automatically.
            </div>
          ) : (
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-zinc-50 text-[11px] font-medium text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400">
                <tr>
                  <th className="px-4 py-2.5">Timestamp (UTC)</th>
                  <th className="px-4 py-2.5">Actor</th>
                  <th className="px-4 py-2.5">Action</th>
                  <th className="px-4 py-2.5">Entity</th>
                  <th className="px-4 py-2.5">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                {filteredLogs.map((row) => (
                  <tr key={row.audit_id}>
                    <td className="whitespace-nowrap px-4 py-2 font-mono text-[11px] text-zinc-500">
                      {row.created_at}
                    </td>
                    <td className="px-4 py-2">
                      <Badge tone={row.actor === "officer_verified" ? "emerald" : row.actor === "anonymous" ? "rose" : "slate"}>
                        {row.actor}
                      </Badge>
                    </td>
                    <td className="px-4 py-2 font-mono text-[11px] font-semibold text-zinc-900 dark:text-zinc-100">
                      {row.action}
                    </td>
                    <td className="px-4 py-2 font-mono text-[11px] text-zinc-600 dark:text-zinc-400">
                      {row.entity_type}{row.entity_id ? `:${row.entity_id}` : ""}
                    </td>
                    <td className="max-w-md truncate px-4 py-2 font-mono text-[11px] text-zinc-500">
                      {row.detail_json}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </Card>
    </div>
  );
}
