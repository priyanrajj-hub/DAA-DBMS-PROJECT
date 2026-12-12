import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Download, Minus, Plus, Users, X } from "lucide-react";
import { api } from "../api/client";
import { CompanyLogo } from "../components/CompanyLogo";
import { StudentAvatar } from "../components/StudentAvatar";
import { useToast } from "../components/Toast";
import {
  AlgorithmSelect,
  Badge,
  Card,
  EmptyState,
  ErrorState,
  LoadingState,
  SeatDots,
} from "../components/UiPrimitives";
import type {
  AlgorithmName,
  CategoryKind,
  OfferStatus,
  OpeningDetailResponse,
  OpeningSummary,
} from "../types/api";

export function OpeningViewPage({
  category,
  algorithm,
  onAlgorithmChange,
  initialOpeningId,
  onSelectStudent,
}: {
  category: CategoryKind;
  algorithm: AlgorithmName;
  onAlgorithmChange: (alg: AlgorithmName) => void;
  initialOpeningId: number | null;
  onSelectStudent: (studentId: number) => void;
}) {
  const { pushToast } = useToast();
  const [openings, setOpenings] = useState<OpeningSummary[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(initialOpeningId);
  const [detail, setDetail] = useState<OpeningDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [updatingCap, setUpdatingCap] = useState(false);
  const [newOrg, setNewOrg] = useState({
    org_name: "",
    kind: category as CategoryKind,
    title: "",
    capacity: 3,
    min_cgpa: 7.0,
    max_backlogs: 0,
    branches_text: "CSE, IT, ECE, AIML",
    skills_text: "python, sql, dsa",
    package_display: "",
    location: "",
  });

  const fetchOpenings = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getOpenings(category, algorithm);
      setOpenings(res.openings);
      if (res.openings.length > 0 && (!selectedId || !res.openings.some((o) => o.opening_id === selectedId))) {
        setSelectedId(initialOpeningId ?? res.openings[0].opening_id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load openings.");
    } finally {
      setLoading(false);
    }
  }, [category, algorithm, initialOpeningId, selectedId]);

  useEffect(() => {
    void fetchOpenings();
  }, [fetchOpenings]);

  useEffect(() => {
    if (initialOpeningId !== null) setSelectedId(initialOpeningId);
  }, [initialOpeningId]);

  useEffect(() => {
    if (selectedId === null) return;
    setLoadingDetail(true);
    void api
      .getOpeningDetail(selectedId, algorithm)
      .then((res) => setDetail(res))
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load opening detail."))
      .finally(() => setLoadingDetail(false));
  }, [selectedId, algorithm]);

  const handleAdjustCapacity = async (delta: number) => {
    if (!detail || updatingCap) return;
    const nextCap = Math.max(1, detail.opening.capacity + delta);
    if (nextCap === detail.opening.capacity) return;
    setUpdatingCap(true);
    try {
      await api.updateOpeningCapacity(detail.opening.opening_id, nextCap, true);
      pushToast("success", "Seat Capacity Updated", `${detail.opening.org_name} capacity set to ${nextCap} & solvers refreshed.`);
      await fetchOpenings();
      const refreshed = await api.getOpeningDetail(detail.opening.opening_id, algorithm);
      setDetail(refreshed);
    } catch (err) {
      pushToast("error", "Capacity Update Blocked", err instanceof Error ? err.message : "Failed to update capacity");
    } finally {
      setUpdatingCap(false);
    }
  };

  const handleCreateOpening = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newOrg.org_name.trim()) return;
    setCreating(true);
    try {
      const branches = newOrg.branches_text
        .split(/[,;/|]+/)
        .map((s) => s.trim().toUpperCase())
        .filter(Boolean);
      const skills = newOrg.skills_text
        .split(/[,;/|]+/)
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean);
      const created = await api.createOpening({
        org_name: newOrg.org_name.trim(),
        kind: newOrg.kind,
        title: newOrg.title.trim() || null,
        capacity: newOrg.capacity,
        min_cgpa: newOrg.min_cgpa,
        max_backlogs: newOrg.max_backlogs,
        branches,
        skills,
        package_display: newOrg.package_display.trim() || null,
        location: newOrg.location.trim() || null,
        rerun_matching: true,
      });
      pushToast("success", "Recruiter Opening Added", `${created.org_name} created (${created.runs_updated} runs refreshed).`);
      setAddModalOpen(false);
      setNewOrg({ ...newOrg, org_name: "", title: "", package_display: "", location: "" });
      await fetchOpenings();
      setSelectedId(created.opening_id);
    } catch (err) {
      pushToast("error", "Could Not Add Opening", err instanceof Error ? err.message : "Creation failed");
    } finally {
      setCreating(false);
    }
  };

  const handleOfferChange = async (studentId: number, status: OfferStatus) => {
    if (!detail?.opening.run_id) return;
    try {
      await api.updateOfferStatus(detail.opening.run_id, studentId, status);
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              applicants: prev.applicants.map((ap) =>
                ap.student_id === studentId ? { ...ap, offer_status: status } : ap
              ),
            }
          : prev
      );
      pushToast("success", "Offer Status Saved", `Marked student #${studentId} as ${status}.`);
    } catch (err) {
      pushToast("error", "Status Update Failed", err instanceof Error ? err.message : "Could not save status");
    }
  };

  if (loading) return <LoadingState label="Loading openings..." />;
  if (error) return <ErrorState message={error} onRetry={fetchOpenings} />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Badge tone="slate">{openings.length} {category} Openings</Badge>
          <button
            type="button"
            onClick={() => {
              setNewOrg((prev) => ({ ...prev, kind: category }));
              setAddModalOpen(true);
            }}
            className="inline-flex items-center gap-1 rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
          >
            <Plus className="h-3.5 w-3.5" />
            Add Opening / Recruiter
          </button>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-zinc-500 dark:text-zinc-400">Seated Roster Algorithm:</span>
          <AlgorithmSelect value={algorithm} onChange={onAlgorithmChange} id="opening-algo" />
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <Card className="p-4 lg:col-span-4">
          <div className="max-h-[680px] space-y-2 overflow-y-auto pr-1">
            {openings.map((op) => {
              const active = op.opening_id === selectedId;
              return (
                <button
                  key={op.opening_id}
                  type="button"
                  onClick={() => setSelectedId(op.opening_id)}
                  className={`w-full rounded-lg border px-3 py-2.5 text-left transition ${
                    active
                      ? "border-zinc-900 bg-zinc-50 dark:border-zinc-200 dark:bg-zinc-900"
                      : "border-zinc-200 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-900/60"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <CompanyLogo
                        orgName={op.org_name}
                        logoUrl={op.logo_url}
                        brandColor={op.brand_color}
                        kind={op.kind}
                        size="sm"
                      />
                      <span className="truncate text-xs font-semibold text-zinc-950 dark:text-zinc-50">
                        {op.org_name}
                      </span>
                    </div>
                    <span className="font-mono text-xs font-semibold tabular-nums">
                      {op.filled}/{op.capacity}
                    </span>
                  </div>
                  {op.title && (
                    <div className="mt-1 truncate text-[11px] text-zinc-500">{op.title}</div>
                  )}
                  <div className="mt-2 flex items-center justify-between">
                    <SeatDots filled={op.filled} capacity={op.capacity} />
                    <span className="text-[10px] text-zinc-400">{op.eligible_applicants} applicants</span>
                  </div>
                </button>
              );
            })}
          </div>
        </Card>

        <div className="space-y-6 lg:col-span-8">
          {loadingDetail || !detail ? (
            <LoadingState label="Ranking eligible applicants by company score..." />
          ) : (
            <>
              <Card className="p-5">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div className="flex items-start gap-3.5">
                    <CompanyLogo
                      orgName={detail.opening.org_name}
                      logoUrl={detail.opening.logo_url}
                      brandColor={detail.opening.brand_color}
                      kind={detail.opening.kind}
                      size="lg"
                    />
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-lg font-semibold text-zinc-950 dark:text-zinc-50">
                          {detail.opening.org_name}
                        </h2>
                        <Badge tone="slate">{detail.opening.kind}</Badge>
                        {detail.opening.package_display && (
                          <Badge tone="emerald">{detail.opening.package_display}</Badge>
                        )}
                        {detail.opening.title && <Badge tone="slate">{detail.opening.title}</Badge>}
                      </div>
                      <div className="mt-2 flex flex-wrap gap-2 text-xs text-zinc-600 dark:text-zinc-300">
                        <span>Min CGPA: <strong className="font-mono">{detail.opening.min_cgpa.toFixed(1)}</strong></span>
                        <span>·</span>
                        <span>
                          Max Backlogs:{" "}
                          <strong className="font-mono">
                            {detail.opening.max_backlogs === 99 ? "No restriction" : detail.opening.max_backlogs}
                          </strong>
                        </span>
                        <span>·</span>
                        <span>Branches: <strong>{detail.opening.branches.join(", ")}</strong></span>
                        {detail.opening.location && (
                          <>
                            <span>·</span>
                            <span>{detail.opening.location}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>
                  <div className="text-right space-y-2">
                    <div className="flex items-center justify-end gap-2">
                      <button
                        type="button"
                        disabled={updatingCap || detail.opening.capacity <= 1}
                        onClick={() => void handleAdjustCapacity(-1)}
                        aria-label="Decrease opening seat capacity"
                        className="rounded-md border border-zinc-200 p-1 text-zinc-600 hover:bg-zinc-50 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-300"
                      >
                        <Minus className="h-3 w-3" />
                      </button>
                      <div className="font-mono text-lg font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                        {detail.opening.filled} / {detail.opening.capacity} seats
                      </div>
                      <button
                        type="button"
                        disabled={updatingCap}
                        onClick={() => void handleAdjustCapacity(1)}
                        aria-label="Increase opening seat capacity"
                        className="rounded-md border border-zinc-200 p-1 text-zinc-600 hover:bg-zinc-50 disabled:opacity-40 dark:border-zinc-700 dark:text-zinc-300"
                      >
                        <Plus className="h-3 w-3" />
                      </button>
                    </div>
                    <div className="flex justify-end">
                      <SeatDots filled={detail.opening.filled} capacity={detail.opening.capacity} />
                    </div>
                    <div className="flex justify-end">
                      <a
                        href={`/api/export/shortlist/${detail.opening.opening_id}?algorithm=${algorithm}`}
                        download
                        className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                      >
                        <Download className="h-3 w-3 text-emerald-600" />
                        Download HR Shortlist CSV
                      </a>
                    </div>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-1.5">
                  <span className="mr-1 text-xs font-medium text-zinc-500">Required Skills:</span>
                  {detail.opening.skills.map((s) => (
                    <Badge key={s} tone="slate">
                      {s}
                    </Badge>
                  ))}
                </div>
              </Card>

              <Card className="overflow-hidden">
                <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-3.5 dark:border-zinc-800">
                  <div className="flex items-center gap-2">
                    <Users className="h-4 w-4 text-zinc-500" />
                    <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                      Eligible Applicants Ranked by Company Score ({detail.applicants.length})
                    </h3>
                  </div>
                  <Badge tone="slate">Score = 50·(skill coverage) + 5·CGPA</Badge>
                </div>

                {detail.applicants.length === 0 ? (
                  <div className="p-6">
                    <EmptyState
                      title="No eligible preferred applicants"
                      description="No students passed all eligibility criteria and ranked this opening."
                    />
                  </div>
                ) : (
                  <div className="max-h-[520px] overflow-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="sticky top-0 bg-zinc-50 text-[11px] font-medium text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400">
                        <tr>
                          <th className="px-4 py-2.5">Rank</th>
                          <th className="px-4 py-2.5">Student</th>
                          <th className="px-4 py-2.5">Branch</th>
                          <th className="px-4 py-2.5 text-right">CGPA</th>
                          <th className="px-4 py-2.5 text-right">Skills</th>
                          <th className="px-4 py-2.5 text-right">Student Pref</th>
                          <th className="px-4 py-2.5 text-right">Company Score</th>
                          <th className="px-4 py-2.5">Status ({algorithm})</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                        {detail.applicants.map((ap, idx) => (
                          <tr
                            key={ap.student_id}
                            onClick={() => onSelectStudent(ap.student_id)}
                            className={`cursor-pointer transition hover:bg-zinc-50 dark:hover:bg-zinc-900/50 ${
                              ap.seated ? "bg-emerald-50/40 dark:bg-emerald-950/15" : ""
                            }`}
                          >
                            <td className="px-4 py-2.5 font-mono text-zinc-500">#{idx + 1}</td>
                            <td className="px-4 py-2.5">
                              <div className="flex items-center gap-2.5">
                                <StudentAvatar name={ap.name} studentId={ap.student_id} size="xs" />
                                <div>
                                  <div className="font-semibold text-zinc-950 dark:text-zinc-100">
                                    {ap.name}
                                  </div>
                                  <div className="font-mono text-[10px] text-zinc-500">{ap.roll_no}</div>
                                </div>
                              </div>
                            </td>
                            <td className="px-4 py-2.5">
                              <Badge tone="slate">{ap.branch}</Badge>
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                              {ap.cgpa.toFixed(2)}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono tabular-nums">
                              {ap.skills_matched}/{ap.skills_required}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono">
                              {ap.pref_rank ? `#${ap.pref_rank}` : "Override"}
                            </td>
                            <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums">
                              {ap.score}
                            </td>
                            <td className="px-4 py-2.5">
                              {ap.seated ? (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <Badge tone="emerald">
                                    <CheckCircle2 className="h-3 w-3" /> Seated
                                  </Badge>
                                  {ap.is_manual_override && <Badge tone="amber">Override</Badge>}
                                  {detail.opening.run_id && (
                                    <select
                                      aria-label={`Offer status for ${ap.name}`}
                                      value={ap.offer_status ?? "PENDING"}
                                      onClick={(e) => e.stopPropagation()}
                                      onChange={(e) => void handleOfferChange(ap.student_id, e.target.value as OfferStatus)}
                                      className="rounded border border-zinc-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-zinc-700 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                                    >
                                      <option value="PENDING">Pending</option>
                                      <option value="ACCEPTED">Accepted</option>
                                      <option value="HOLD">Hold</option>
                                      <option value="DECLINED">Declined</option>
                                    </select>
                                  )}
                                </div>
                              ) : (
                                <span className="text-zinc-400">Not seated</span>
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>
            </>
          )}
        </div>
      </div>

      {addModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Add new recruiter or project opening"
        >
          <div className="w-full max-w-lg rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xl dark:border-zinc-800 dark:bg-[#111113]">
            <div className="flex items-center justify-between border-b border-zinc-200 pb-3 dark:border-zinc-800">
              <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                Add New Opening / Recruiter Drive
              </h3>
              <button
                type="button"
                onClick={() => setAddModalOpen(false)}
                className="rounded-md p-1 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreateOpening} className="mt-4 space-y-3 text-xs">
              <div className="grid gap-3 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-300">
                    Company / Faculty Guide Name
                  </label>
                  <input
                    type="text"
                    required
                    value={newOrg.org_name}
                    onChange={(e) => setNewOrg({ ...newOrg, org_name: e.target.value })}
                    placeholder="e.g., Atlassian"
                    className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-300">
                    Category
                  </label>
                  <select
                    value={newOrg.kind}
                    onChange={(e) => setNewOrg({ ...newOrg, kind: e.target.value as CategoryKind })}
                    className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 dark:border-zinc-700 dark:bg-zinc-950"
                  >
                    <option value="PLACEMENT">PLACEMENT</option>
                    <option value="INTERNSHIP">INTERNSHIP</option>
                    <option value="PROJECT">PROJECT</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-300">
                    Role / Project Title
                  </label>
                  <input
                    type="text"
                    value={newOrg.title}
                    onChange={(e) => setNewOrg({ ...newOrg, title: e.target.value })}
                    placeholder="e.g., Backend Engineer"
                    className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-300">
                    Package / Stipend
                  </label>
                  <input
                    type="text"
                    value={newOrg.package_display}
                    onChange={(e) => setNewOrg({ ...newOrg, package_display: e.target.value })}
                    placeholder="e.g., ₹24 LPA"
                    className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-300">
                    Seat Capacity
                  </label>
                  <input
                    type="number"
                    min={1}
                    max={200}
                    required
                    value={newOrg.capacity}
                    onChange={(e) => setNewOrg({ ...newOrg, capacity: Math.max(1, Number(e.target.value)) })}
                    className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-300">
                    Min CGPA Cutoff
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min={0}
                    max={10}
                    required
                    value={newOrg.min_cgpa}
                    onChange={(e) => setNewOrg({ ...newOrg, min_cgpa: Number(e.target.value) })}
                    className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-300">
                    Allowed Branches (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={newOrg.branches_text}
                    onChange={(e) => setNewOrg({ ...newOrg, branches_text: e.target.value })}
                    className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-300">
                    Required Skills (comma-separated)
                  </label>
                  <input
                    type="text"
                    value={newOrg.skills_text}
                    onChange={(e) => setNewOrg({ ...newOrg, skills_text: e.target.value })}
                    className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 dark:border-zinc-700 dark:bg-zinc-950"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setAddModalOpen(false)}
                  className="rounded-lg border border-zinc-200 px-3 py-2 text-xs font-medium text-zinc-600 dark:border-zinc-700 dark:text-zinc-300"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating}
                  className="rounded-lg bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
                >
                  {creating ? "Adding & Re-solving..." : "Create Opening"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
