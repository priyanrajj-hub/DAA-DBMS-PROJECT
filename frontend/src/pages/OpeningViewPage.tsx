import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Users } from "lucide-react";
import { api } from "../api/client";
import { CompanyLogo } from "../components/CompanyLogo";
import { StudentAvatar } from "../components/StudentAvatar";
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
  const [openings, setOpenings] = useState<OpeningSummary[]>([]);
  const [selectedId, setSelectedId] = useState<number | null>(initialOpeningId);
  const [detail, setDetail] = useState<OpeningDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [error, setError] = useState<string | null>(null);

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

  if (loading) return <LoadingState label="Loading openings..." />;
  if (error) return <ErrorState message={error} onRetry={fetchOpenings} />;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Badge tone="slate">{openings.length} {category} Openings</Badge>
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
                  <div className="text-right">
                    <div className="font-mono text-lg font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
                      {detail.opening.filled} / {detail.opening.capacity} seats
                    </div>
                    <div className="mt-1 flex justify-end">
                      <SeatDots filled={detail.opening.filled} capacity={detail.opening.capacity} />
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
                                <div className="flex items-center gap-1.5">
                                  <Badge tone="emerald">
                                    <CheckCircle2 className="h-3 w-3" /> Seated
                                  </Badge>
                                  {ap.is_manual_override && <Badge tone="amber">Override</Badge>}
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
    </div>
  );
}
