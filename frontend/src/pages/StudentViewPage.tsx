import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, FileCheck2, Printer, Search, X, XCircle } from "lucide-react";
import { api } from "../api/client";
import { StudentAvatar } from "../components/StudentAvatar";
import { useToast } from "../components/Toast";
import { Badge, Card, EmptyState, ErrorState, LoadingState } from "../components/UiPrimitives";
import {
  ALGORITHMS,
  CATEGORIES,
  type CategoryKind,
  type InstitutionConfig,
  type OfferStatus,
  type StudentDetailResponse,
  type StudentSummary,
} from "../types/api";

export function StudentViewPage({
  category,
  initialStudentId,
  institution,
  availableBranches = ["CSE", "CCE", "ECE", "EEE", "IT", "MECH"],
}: {
  category: CategoryKind;
  initialStudentId: number | null;
  institution?: InstitutionConfig | null;
  availableBranches?: string[];
}) {
  const { pushToast } = useToast();
  const [students, setStudents] = useState<StudentSummary[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(initialStudentId);
  const [detail, setDetail] = useState<StudentDetailResponse | null>(null);
  const [search, setSearch] = useState("");
  const [branch, setBranch] = useState("");
  const [loadingList, setLoadingList] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [slipOpen, setSlipOpen] = useState(false);

  const fetchList = useCallback(async () => {
    setLoadingList(true);
    setError(null);
    try {
      const res = await api.getStudents(search, branch);
      setStudents(res.students);
      setSelectedId((prev) => {
        if (prev !== null && res.students.some((s) => s.student_id === prev)) return prev;
        if (initialStudentId !== null && res.students.some((s) => s.student_id === initialStudentId)) {
          return initialStudentId;
        }
        return res.students[0]?.student_id ?? null;
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load students.");
    } finally {
      setLoadingList(false);
    }
  }, [search, branch, initialStudentId]);

  useEffect(() => {
    void fetchList();
  }, [fetchList]);

  useEffect(() => {
    if (initialStudentId !== null) setSelectedId(initialStudentId);
  }, [initialStudentId]);

  useEffect(() => {
    if (selectedId === null) return;
    setLoadingDetail(true);
    void api
      .getStudentDetail(selectedId)
      .then((res) => setDetail(res))
      .catch((err) => setError(err instanceof Error ? err.message : "Failed to load student detail."))
      .finally(() => setLoadingDetail(false));
  }, [selectedId]);

  if (error) return <ErrorState message={error} onRetry={fetchList} />;

  const activeEligibility = detail
    ? detail.openings_eligibility.filter((o) => o.kind === category)
    : [];

  const mcmfSeats = detail?.allocations_by_algorithm?.MinCostMaxFlow;
  const hasAnySeat = Boolean(mcmfSeats && CATEGORIES.some((k) => mcmfSeats[k] !== null));

  const handleOfferChange = async (kindKey: CategoryKind, status: OfferStatus) => {
    const seat = detail?.allocations_by_algorithm?.MinCostMaxFlow?.[kindKey];
    if (!seat?.run_id || !detail) return;
    try {
      await api.updateOfferStatus(seat.run_id, detail.student.student_id, status);
      setDetail((prev) =>
        prev
          ? {
              ...prev,
              allocations_by_algorithm: {
                ...prev.allocations_by_algorithm,
                MinCostMaxFlow: {
                  ...prev.allocations_by_algorithm.MinCostMaxFlow,
                  [kindKey]: { ...seat, offer_status: status },
                },
              },
            }
          : prev
      );
      pushToast("success", "Offer Response Saved", `${detail.student.name} (${kindKey}) set to ${status}.`);
    } catch (err) {
      pushToast("error", "Save Failed", err instanceof Error ? err.message : "Unable to update offer status");
    }
  };

  const branchChoices = Array.from(
    new Set([...availableBranches, ...students.map((s) => s.branch)])
  ).sort();

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      <Card className="flex flex-col p-4 lg:col-span-4">
        <div className="space-y-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-zinc-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search roll no or student name..."
              aria-label="Search students"
              className="w-full rounded-lg border border-zinc-200 bg-white py-2 pl-9 pr-3 text-xs focus:border-zinc-400 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900"
            />
          </div>
          <select
            value={branch}
            onChange={(e) => setBranch(e.target.value)}
            aria-label="Filter by branch"
            className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-900"
          >
            <option value="">All Branches</option>
            {branchChoices.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>
        </div>

        <div className="mt-3 max-h-[640px] space-y-1.5 overflow-y-auto pr-1">
          {loadingList ? (
            <LoadingState label="Searching..." />
          ) : students.length === 0 ? (
            <EmptyState title="No students found" />
          ) : (
            students.map((st) => {
              const active = st.student_id === selectedId;
              return (
                <button
                  key={st.student_id}
                  type="button"
                  onClick={() => setSelectedId(st.student_id)}
                  className={`w-full rounded-lg border px-3 py-2.5 text-left transition ${
                    active
                      ? "border-zinc-900 bg-zinc-50 dark:border-zinc-200 dark:bg-zinc-900"
                      : "border-zinc-200 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-900/60"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <StudentAvatar name={st.name} studentId={st.student_id} size="sm" />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-semibold text-zinc-950 dark:text-zinc-50">
                          {st.name}
                        </div>
                        <div className="font-mono text-[10px] text-zinc-500">{st.roll_no}</div>
                      </div>
                    </div>
                    <div className="text-right">
                      <Badge tone="slate">{st.branch}</Badge>
                      <div className="mt-0.5 font-mono text-[10px] text-zinc-500 tabular-nums">
                        {st.cgpa.toFixed(2)}
                      </div>
                    </div>
                  </div>
                  {(st.placement_org || st.internship_org) && (
                    <div className="mt-2 flex flex-wrap gap-1 text-[10px]">
                      {st.placement_org && <Badge tone="emerald">P: {st.placement_org}</Badge>}
                      {st.internship_org && <Badge tone="cyan">I: {st.internship_org}</Badge>}
                    </div>
                  )}
                </button>
              );
            })
          )}
        </div>
      </Card>

      <div className="space-y-6 lg:col-span-8">
        {loadingDetail || !detail ? (
          <LoadingState label="Loading student eligibility & allocation matrix..." />
        ) : (
          <>
            <Card className="p-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-start gap-3.5">
                  <StudentAvatar
                    name={detail.student.name}
                    studentId={detail.student.student_id}
                    size="lg"
                  />
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-semibold text-zinc-950 dark:text-zinc-50">
                        {detail.student.name}
                      </h2>
                      <Badge tone="indigo">{detail.student.roll_no}</Badge>
                      <Badge tone="slate">{detail.student.branch}</Badge>
                      {detail.student.cgpa_imputed === 1 && (
                        <Badge tone="amber">CGPA Imputed (Branch Median)</Badge>
                      )}
                    </div>
                    <p className="mt-2 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
                      <span className="font-medium text-zinc-500">Extracted from Resume:</span>{" "}
                      {detail.student.resume_text || "—"}
                    </p>
                  </div>
                </div>
                <div className="flex gap-5 text-right">
                  <div>
                    <div className="text-[11px] text-zinc-500">CGPA</div>
                    <div className="font-mono text-xl font-semibold tabular-nums">
                      {detail.student.cgpa.toFixed(2)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-zinc-500">Backlogs</div>
                    <div className="font-mono text-xl font-semibold tabular-nums">
                      {detail.student.backlogs}
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="mr-1 text-xs font-medium text-zinc-500">Skills:</span>
                  {detail.student.skills.length === 0 ? (
                    <Badge tone="rose">No canonical skills extracted</Badge>
                  ) : (
                    detail.student.skills.map((s) => (
                      <Badge key={s} tone="emerald">
                        {s}
                      </Badge>
                    ))
                  )}
                </div>
                {hasAnySeat && (
                  <button
                    type="button"
                    onClick={() => setSlipOpen(true)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                  >
                    <FileCheck2 className="h-3.5 w-3.5 text-emerald-600" />
                    Official Allotment Slip
                  </button>
                )}
              </div>
            </Card>

            <Card className="overflow-hidden">
              <div className="border-b border-zinc-200 px-5 py-3.5 dark:border-zinc-800">
                <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                  Allocation Comparison Across All 6 Algorithms
                </h3>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Compare placement, internship, and project allocations for this student across every solver
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-zinc-50 text-[11px] font-medium text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400">
                    <tr>
                      <th className="px-4 py-2.5">Algorithm</th>
                      {CATEGORIES.map((k) => (
                        <th key={k} className="px-4 py-2.5">
                          {k}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                    {ALGORITHMS.map((alg) => (
                      <tr key={alg.id}>
                        <td className="px-4 py-2.5 font-medium">{alg.label}</td>
                        {CATEGORIES.map((k) => {
                          const seat = detail.allocations_by_algorithm[alg.id]?.[k];
                          return (
                            <td key={k} className="px-4 py-2.5">
                              {seat ? (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <Badge tone="emerald">{seat.org_name}</Badge>
                                  {seat.pref_rank && (
                                    <span className="font-mono text-[10px] text-zinc-500">
                                      #{seat.pref_rank}
                                    </span>
                                  )}
                                  {alg.id === "MinCostMaxFlow" && seat.run_id && (
                                    <select
                                      aria-label={`Offer status for ${k}`}
                                      value={seat.offer_status ?? "PENDING"}
                                      onChange={(e) => void handleOfferChange(k, e.target.value as OfferStatus)}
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
                                <span className="text-zinc-400">Unplaced</span>
                              )}
                            </td>
                          );
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>

            <Card className="p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                    Opening Eligibility &amp; Preference Audit ({category})
                  </h3>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Ranked preferences shown first, followed by remaining openings and exact ineligibility reasons
                  </p>
                </div>
                <Badge tone="slate">
                  {activeEligibility.filter((o) => o.in_bipartite_graph).length} Active Graph Edges
                </Badge>
              </div>

              <div className="max-h-96 overflow-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-zinc-50 text-[11px] font-medium text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400">
                    <tr>
                      <th className="px-3 py-2.5">Opening</th>
                      <th className="px-3 py-2.5 text-center">Pref Rank</th>
                      <th className="px-3 py-2.5 text-right">Company Score</th>
                      <th className="px-3 py-2.5">Eligibility Status / Reasons</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                    {[...activeEligibility]
                      .sort((a, b) => (a.pref_rank ?? 999) - (b.pref_rank ?? 999) || b.score - a.score)
                      .map((item) => (
                        <tr key={item.opening_id}>
                          <td className="px-3 py-2.5">
                            <div className="font-semibold text-zinc-950 dark:text-zinc-100">
                              {item.org_name}
                            </div>
                            <div className="text-[10px] text-zinc-500">
                              Min CGPA {item.min_cgpa.toFixed(1)} · Skills: {item.required_skills.join(", ")}
                            </div>
                          </td>
                          <td className="px-3 py-2.5 text-center font-mono">
                            {item.pref_rank ? <Badge tone="cyan">#{item.pref_rank}</Badge> : "—"}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums">
                            {item.eligible ? item.score : "—"}
                          </td>
                          <td className="px-3 py-2.5">
                            {item.eligible ? (
                              <div className="flex flex-wrap items-center gap-1.5 text-emerald-700 dark:text-emerald-400">
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                                <span>
                                  {item.preferred
                                    ? `Eligible & Preferred (matched: ${item.matched_skills.join(", ")})`
                                    : "Eligible (not in student's preference list)"}
                                </span>
                              </div>
                            ) : (
                              <div className="flex flex-wrap items-center gap-1 text-rose-700 dark:text-rose-400">
                                <XCircle className="h-3.5 w-3.5 shrink-0" />
                                <span>{item.ineligibility_reasons.join(" · ")}</span>
                              </div>
                            )}
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </>
        )}
      </div>

      {slipOpen && detail && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-label="Official student allotment slip"
        >
          <div className="w-full max-w-xl rounded-2xl border border-zinc-200 bg-white p-6 shadow-2xl dark:border-zinc-800 dark:bg-[#111113]">
            <div className="flex items-start justify-between gap-3 border-b border-zinc-200 pb-4 dark:border-zinc-800">
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-zinc-500">
                  {institution?.college_name || "Campus Career & Placement Cell"} ·{" "}
                  {institution?.academic_cycle || "2026–27 Placement Cycle"}
                </div>
                <h3 className="mt-1 text-base font-semibold text-zinc-950 dark:text-zinc-50">
                  Official Provisional Seat Allotment Slip
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setSlipOpen(false)}
                className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 no-print"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-4 flex items-center gap-3.5 rounded-xl border border-zinc-200 bg-zinc-50/70 p-3.5 dark:border-zinc-800 dark:bg-zinc-900/50">
              <StudentAvatar name={detail.student.name} studentId={detail.student.student_id} size="md" />
              <div className="flex-1">
                <div className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                  {detail.student.name}
                </div>
                <div className="font-mono text-xs text-zinc-500">
                  {detail.student.roll_no} · Branch {detail.student.branch} · CGPA {detail.student.cgpa.toFixed(2)}
                </div>
              </div>
              <Badge tone="emerald">MinCostMaxFlow</Badge>
            </div>

            <div className="mt-4 space-y-2.5">
              {CATEGORIES.map((k) => {
                const seat = mcmfSeats?.[k];
                return (
                  <div
                    key={k}
                    className="flex items-center justify-between gap-3 rounded-lg border border-zinc-200 px-3.5 py-2.5 text-xs dark:border-zinc-800"
                  >
                    <div>
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-zinc-500">
                        {k}
                      </div>
                      <div className="mt-0.5 font-semibold text-zinc-950 dark:text-zinc-100">
                        {seat ? seat.org_name : "Unplaced"}
                      </div>
                      {seat?.title && (
                        <div className="text-[11px] text-zinc-500">
                          {seat.title} {seat.package_display ? `· ${seat.package_display}` : ""}
                        </div>
                      )}
                    </div>
                    {seat && (
                      <Badge tone={seat.offer_status === "ACCEPTED" ? "emerald" : seat.offer_status === "DECLINED" ? "rose" : "slate"}>
                        {seat.offer_status ?? "PENDING"}
                      </Badge>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="mt-5 flex items-end justify-between border-t border-zinc-200 pt-4 text-xs dark:border-zinc-800">
              <div>
                <div className="font-semibold text-zinc-800 dark:text-zinc-200">
                  {institution?.coordinator_name || "Training & Placement Officer"}
                </div>
                <div className="text-[11px] text-zinc-500">
                  {institution?.coordinator_email || "placement@college.edu"}
                </div>
              </div>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3.5 py-2 text-xs font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 no-print"
              >
                <Printer className="h-3.5 w-3.5" />
                Print Slip / PDF
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
