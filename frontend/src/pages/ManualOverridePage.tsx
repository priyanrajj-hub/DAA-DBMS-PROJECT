import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, ArrowRightLeft, RefreshCw, ShieldCheck, UserMinus } from "lucide-react";
import { api } from "../api/client";
import { CompanyLogo } from "../components/CompanyLogo";
import { useToast } from "../components/Toast";
import {
  AlgorithmSelect,
  Badge,
  Card,
  ErrorState,
  LoadingState,
  SeatDots,
} from "../components/UiPrimitives";
import type { AlgorithmName, CategoryKind } from "../types/api";

export function ManualOverridePage({
  category,
  algorithm,
  onAlgorithmChange,
}: {
  category: CategoryKind;
  algorithm: AlgorithmName;
  onAlgorithmChange: (alg: AlgorithmName) => void;
}) {
  const { pushToast } = useToast();
  const [context, setContext] = useState<Awaited<ReturnType<typeof api.getOverrideContext>> | null>(null);
  const [selectedStudentId, setSelectedStudentId] = useState<number | "">("");
  const [selectedOpeningId, setSelectedOpeningId] = useState<number | "">("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [triggerError, setTriggerError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadContext = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getOverrideContext(category, algorithm);
      setContext(res);
      if (res.students.length > 0 && selectedStudentId === "") {
        setSelectedStudentId(res.students[0].student_id);
      }
      if (res.openings.length > 0 && selectedOpeningId === "") {
        setSelectedOpeningId(res.openings[0].opening_id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load override context.");
    } finally {
      setLoading(false);
    }
  }, [category, algorithm, selectedStudentId, selectedOpeningId]);

  useEffect(() => {
    void loadContext();
  }, [loadContext]);

  const handleMove = async (targetOpeningId: number | null) => {
    if (!context || selectedStudentId === "") return;
    setSubmitting(true);
    setTriggerError(null);
    try {
      const res = await api.moveOverride(context.run.run_id, Number(selectedStudentId), targetOpeningId);
      pushToast("success", "Override applied", res.message);
      await loadContext();
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Override rejected";
      setTriggerError(msg);
      pushToast("error", "SQLite Capacity Trigger Rejected Move", msg);
    } finally {
      setSubmitting(false);
    }
  };

  const handleBackfillWaitlist = async () => {
    setSubmitting(true);
    setTriggerError(null);
    try {
      const res = await api.promoteWaitlist(category, algorithm);
      pushToast(
        res.promoted_count > 0 || res.freed_declined > 0 ? "success" : "info",
        "Waitlist Backfill Complete",
        `Freed ${res.freed_declined} declined offer(s), promoted ${res.promoted_count} eligible student(s).`
      );
      await loadContext();
    } catch (err) {
      pushToast("error", "Waitlist Backfill Failed", err instanceof Error ? err.message : "Failed to backfill");
    } finally {
      setSubmitting(false);
    }
  };

  if (loading) return <LoadingState label="Loading allocation state and DB triggers..." />;
  if (error || !context) return <ErrorState message={error ?? "Missing context"} onRetry={loadContext} />;

  const selectedStudent = context.students.find((s) => s.student_id === Number(selectedStudentId));
  const fullOpening = context.openings.find((o) => o.filled >= o.capacity && o.opening_id !== selectedStudent?.current_opening_id);
  const filteredStudents = context.students.filter((s) => {
    if (!search.trim()) return true;
    const q = search.trim().toLowerCase();
    return s.roll_no.toLowerCase().includes(q) || s.name.toLowerCase().includes(q);
  });

  return (
    <div className="space-y-6">
      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <Badge tone="slate">Trigger-Protected Allocation Editor</Badge>
              <Badge tone="emerald">
                <ShieldCheck className="h-3 w-3" /> trg_capacity &amp; trg_capacity_update Active
              </Badge>
            </div>
            <h2 className="mt-2 text-base font-semibold text-zinc-950 dark:text-zinc-50">
              Manual Seat Override ({category} · Run #{context.run.run_id})
            </h2>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Reassign students manually or test the SQLite capacity trigger by attempting to move a student into a full opening.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleBackfillWaitlist()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
            >
              <RefreshCw className="h-3.5 w-3.5 text-emerald-600" />
              Backfill Declined Seats
            </button>
            <AlgorithmSelect value={algorithm} onChange={onAlgorithmChange} id="override-algo" />
          </div>
        </div>

        <div className="mt-5 grid gap-4 md:grid-cols-12">
          <div className="md:col-span-5">
            <label htmlFor="ovr-student" className="mb-1.5 block text-xs font-medium text-zinc-600 dark:text-zinc-300">
              1. Select Student
            </label>
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter roll no or name..."
              className="mb-2 w-full rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-900"
            />
            <select
              id="ovr-student"
              value={selectedStudentId}
              onChange={(e) => setSelectedStudentId(Number(e.target.value))}
              className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
            >
              {filteredStudents.map((s) => (
                <option key={s.student_id} value={s.student_id}>
                  {s.roll_no} — {s.name} ({s.branch}, {s.cgpa.toFixed(2)}) [
                  {s.current_org_name ? `Placed: ${s.current_org_name}` : "Unplaced"}]
                </option>
              ))}
            </select>
          </div>

          <div className="md:col-span-5">
            <label htmlFor="ovr-opening" className="mb-1.5 block text-xs font-medium text-zinc-600 dark:text-zinc-300">
              2. Target Opening ({category})
            </label>
            <select
              id="ovr-opening"
              value={selectedOpeningId}
              onChange={(e) => setSelectedOpeningId(Number(e.target.value))}
              className="mt-9 w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900"
            >
              {context.openings.map((o) => {
                const full = o.filled >= o.capacity;
                return (
                  <option key={o.opening_id} value={o.opening_id}>
                    {o.org_name} — {o.filled}/{o.capacity} seats {full ? "(FULL - DB Trigger Blocks)" : "(Open)"}
                  </option>
                );
              })}
            </select>
          </div>

          <div className="flex flex-col justify-end gap-2 md:col-span-2">
            <button
              type="button"
              disabled={submitting || selectedStudentId === "" || selectedOpeningId === ""}
              onClick={() => void handleMove(Number(selectedOpeningId))}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-zinc-900 px-3 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
            >
              <ArrowRightLeft className="h-3.5 w-3.5" />
              Move Student
            </button>
            <button
              type="button"
              disabled={submitting || !selectedStudent?.current_opening_id}
              onClick={() => void handleMove(null)}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
            >
              <UserMinus className="h-3.5 w-3.5" />
              Unassign
            </button>
          </div>
        </div>

        {fullOpening && selectedStudent && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-xs dark:border-amber-900/50 dark:bg-amber-950/30">
            <span className="text-amber-900 dark:text-amber-200">
              Want to verify the SQLite trigger live? Attempt to seat{" "}
              <strong>{selectedStudent.name}</strong> into full opening <strong>{fullOpening.org_name}</strong> ({fullOpening.filled}/{fullOpening.capacity}).
            </span>
            <button
              type="button"
              disabled={submitting}
              onClick={() => {
                setSelectedOpeningId(fullOpening.opening_id);
                void handleMove(fullOpening.opening_id);
              }}
              className="rounded-md bg-amber-600 px-3 py-1 font-medium text-white hover:bg-amber-500"
            >
              Test DB Capacity Trigger
            </button>
          </div>
        )}

        {triggerError && (
          <div
            role="alert"
            className="mt-4 flex items-start gap-2.5 rounded-lg border border-rose-200 bg-rose-50 p-3.5 text-xs text-rose-800 dark:border-rose-900/60 dark:bg-rose-950/40 dark:text-rose-200"
          >
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600 dark:text-rose-400" />
            <div>
              <div className="font-semibold">Database Integrity Error (409 Conflict)</div>
              <div className="mt-0.5">{triggerError}</div>
            </div>
          </div>
        )}
      </Card>

      <Card className="p-5">
        <h3 className="mb-3 text-sm font-semibold text-zinc-950 dark:text-zinc-50">
          Live Opening Seat Capacities ({category} · {algorithm})
        </h3>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {context.openings.map((o) => {
            const full = o.filled >= o.capacity;
            return (
              <button
                key={o.opening_id}
                type="button"
                onClick={() => setSelectedOpeningId(o.opening_id)}
                className={`rounded-lg border p-3 text-left transition ${
                  Number(selectedOpeningId) === o.opening_id
                    ? "border-zinc-900 bg-zinc-50 dark:border-zinc-200 dark:bg-zinc-900"
                    : "border-zinc-200 hover:border-zinc-300 dark:border-zinc-800"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <CompanyLogo
                      orgName={o.org_name}
                      logoUrl={o.logo_url}
                      brandColor={o.brand_color}
                      kind={o.kind}
                      size="sm"
                    />
                    <span className="truncate text-xs font-semibold">{o.org_name}</span>
                  </div>
                  <Badge tone={full ? "rose" : "emerald"}>
                    {o.filled}/{o.capacity}
                  </Badge>
                </div>
                <div className="mt-2">
                  <SeatDots filled={o.filled} capacity={o.capacity} />
                </div>
              </button>
            );
          })}
        </div>
      </Card>
    </div>
  );
}
