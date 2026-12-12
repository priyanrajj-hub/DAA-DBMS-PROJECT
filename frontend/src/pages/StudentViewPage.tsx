import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Search, XCircle } from "lucide-react";
import { api } from "../api/client";
import { Badge, Card, EmptyState, ErrorState, LoadingState } from "../components/UiPrimitives";
import {
  ALGORITHMS,
  CATEGORIES,
  type CategoryKind,
  type StudentDetailResponse,
  type StudentSummary,
} from "../types/api";

export function StudentViewPage({
  category,
  initialStudentId,
}: {
  category: CategoryKind;
  initialStudentId: number | null;
}) {
  const [students, setStudents] = useState<StudentSummary[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(initialStudentId);
  const [detail, setDetail] = useState<StudentDetailResponse | null>(null);
  const [search, setSearch] = useState("");
  const [branch, setBranch] = useState("");
  const [loadingList, setLoadingList] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchList = useCallback(async () => {
    setLoadingList(true);
    setError(null);
    try {
      const res = await api.getStudents(search, branch);
      setStudents(res.students);
      if (res.students.length > 0 && (!selectedId || !res.students.some((s) => s.student_id === selectedId))) {
        setSelectedId(initialStudentId ?? res.students[0].student_id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load students.");
    } finally {
      setLoadingList(false);
    }
  }, [search, branch, initialStudentId, selectedId]);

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

  return (
    <div className="grid gap-6 lg:grid-cols-12">
      {/* Left Student Directory */}
      <Card className="flex flex-col p-4 lg:col-span-4">
        <div className="space-y-2.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search roll no or student name..."
              aria-label="Search students"
              className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-9 pr-3 text-xs focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
            />
          </div>
          <select
            value={branch}
            onChange={(e) => setBranch(e.target.value)}
            aria-label="Filter by branch"
            className="w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
          >
            <option value="">All Branches</option>
            {["CSE", "CCE", "ECE", "EEE", "IT", "MECH"].map((b) => (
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
                  className={`w-full rounded-xl border px-3 py-2.5 text-left transition ${
                    active
                      ? "border-indigo-500 bg-indigo-500/10"
                      : "border-slate-200 hover:bg-slate-50 dark:border-slate-800 dark:hover:bg-slate-900/60"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold text-slate-900 dark:text-white">{st.name}</span>
                    <Badge tone="slate">{st.branch}</Badge>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                    <span className="font-mono">{st.roll_no}</span>
                    <span className="font-mono tabular-nums">CGPA {st.cgpa.toFixed(2)}</span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap gap-1 text-[10px]">
                    {st.placement_org && <Badge tone="emerald">P: {st.placement_org}</Badge>}
                    {st.internship_org && <Badge tone="cyan">I: {st.internship_org}</Badge>}
                  </div>
                </button>
              );
            })
          )}
        </div>
      </Card>

      {/* Right Student Diagnostic Pane */}
      <div className="space-y-6 lg:col-span-8">
        {loadingDetail || !detail ? (
          <LoadingState label="Loading student eligibility & allocation matrix..." />
        ) : (
          <>
            {/* Profile Card */}
            <Card className="p-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                      {detail.student.name}
                    </h2>
                    <Badge tone="indigo">{detail.student.roll_no}</Badge>
                    <Badge tone="cyan">{detail.student.branch}</Badge>
                    {detail.student.cgpa_imputed === 1 && (
                      <Badge tone="amber">CGPA Imputed (Branch Median)</Badge>
                    )}
                  </div>
                  <p className="mt-2 rounded-xl bg-slate-100 px-3 py-2 text-xs text-slate-600 dark:bg-slate-900 dark:text-slate-300">
                    <span className="font-semibold text-slate-500">Extracted from Resume:</span>{" "}
                    {detail.student.resume_text || "—"}
                  </p>
                </div>
                <div className="flex gap-4 text-right">
                  <div>
                    <div className="text-[11px] uppercase text-slate-500">CGPA</div>
                    <div className="font-mono text-xl font-bold tabular-nums">
                      {detail.student.cgpa.toFixed(2)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] uppercase text-slate-500">Backlogs</div>
                    <div className="font-mono text-xl font-bold tabular-nums">
                      {detail.student.backlogs}
                    </div>
                  </div>
                </div>
              </div>

              <div className="mt-4 flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-xs font-semibold text-slate-500">Skills:</span>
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
            </Card>

            {/* Allocation Under Each Algorithm */}
            <Card className="overflow-hidden">
              <div className="border-b border-slate-200 px-5 py-3.5 dark:border-slate-800">
                <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                  Allocation Comparison Across All 6 Algorithms
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  See how greedy, stable matching, and max-flow variations place this student across all 3 categories
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-100 text-[11px] font-semibold uppercase text-slate-600 dark:bg-slate-900 dark:text-slate-400">
                    <tr>
                      <th className="px-4 py-2.5">Algorithm</th>
                      {CATEGORIES.map((k) => (
                        <th key={k} className="px-4 py-2.5">
                          {k}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80">
                    {ALGORITHMS.map((alg) => (
                      <tr key={alg.id}>
                        <td className="px-4 py-2.5 font-semibold">{alg.label}</td>
                        {CATEGORIES.map((k) => {
                          const seat = detail.allocations_by_algorithm[alg.id]?.[k];
                          return (
                            <td key={k} className="px-4 py-2.5">
                              {seat ? (
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <Badge tone="emerald">{seat.org_name}</Badge>
                                  {seat.pref_rank && (
                                    <span className="font-mono text-[10px] text-slate-500">
                                      #{seat.pref_rank}
                                    </span>
                                  )}
                                </div>
                              ) : (
                                <span className="text-slate-400">Unplaced</span>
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

            {/* Ranked Preferences & Per-Opening Eligibility */}
            <Card className="p-5">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    Opening Eligibility & Preference Audit ({category})
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Ranked preferences shown first, followed by remaining openings and exact ineligibility reasons
                  </p>
                </div>
                <Badge tone="indigo">
                  {activeEligibility.filter((o) => o.in_bipartite_graph).length} Active Graph Edges
                </Badge>
              </div>

              <div className="max-h-96 overflow-auto rounded-xl border border-slate-200 dark:border-slate-800">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-slate-100 text-[11px] font-semibold uppercase text-slate-600 dark:bg-slate-900 dark:text-slate-400">
                    <tr>
                      <th className="px-3 py-2.5">Opening</th>
                      <th className="px-3 py-2.5 text-center">Pref Rank</th>
                      <th className="px-3 py-2.5 text-right">Company Score</th>
                      <th className="px-3 py-2.5">Eligibility Status / Reasons</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80">
                    {[...activeEligibility]
                      .sort((a, b) => (a.pref_rank ?? 999) - (b.pref_rank ?? 999) || b.score - a.score)
                      .map((item) => (
                        <tr key={item.opening_id}>
                          <td className="px-3 py-2.5">
                            <div className="font-semibold text-slate-900 dark:text-white">
                              {item.org_name}
                            </div>
                            <div className="text-[10px] text-slate-500">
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
                              <div className="flex flex-wrap items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                                <span>
                                  {item.preferred
                                    ? `Eligible & Preferred (matched: ${item.matched_skills.join(", ")})`
                                    : "Eligible (not in student's preference list)"}
                                </span>
                              </div>
                            ) : (
                              <div className="flex flex-wrap items-center gap-1 text-rose-600 dark:text-rose-400">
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
    </div>
  );
}
