import { useCallback, useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { ArrowRight, Globe2, ShieldAlert } from "lucide-react";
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
import type { AlgorithmName, CategoryKind, DashboardResponse, InstitutionConfig } from "../types/api";

export function DashboardPage({
  category,
  algorithm,
  onAlgorithmChange,
  onSelectStudent,
  onSelectOpening,
  onOpenLab,
  onOpenDataStudio,
  institution,
  onOpenCollegeModal,
}: {
  category: CategoryKind;
  algorithm: AlgorithmName;
  onAlgorithmChange: (alg: AlgorithmName) => void;
  onSelectStudent: (studentId: number) => void;
  onSelectOpening: (openingId: number) => void;
  onOpenLab: () => void;
  onOpenDataStudio: () => void;
  institution?: InstitutionConfig | null;
  onOpenCollegeModal?: () => void;
}) {
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [branchFilter, setBranchFilter] = useState("ALL");
  const [search, setSearch] = useState("");

  const fetchDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getDashboard(category, algorithm);
      setData(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load dashboard.");
    } finally {
      setLoading(false);
    }
  }, [category, algorithm]);

  useEffect(() => {
    void fetchDashboard();
  }, [fetchDashboard]);

  if (loading) return <LoadingState label="Loading placement analytics..." />;
  if (error || !data) return <ErrorState message={error ?? "No data"} onRetry={fetchDashboard} />;

  const { kpis, category_summary, opening_fill_rates, branch_placement, unplaced_students } = data;

  const filteredUnplaced = unplaced_students.filter((st) => {
    if (branchFilter !== "ALL" && st.branch !== branchFilter) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      return st.roll_no.toLowerCase().includes(q) || st.name.toLowerCase().includes(q);
    }
    return true;
  });

  const branches = Array.from(new Set(branch_placement.map((b) => b.branch)));
  const partnerSample = opening_fill_rates.slice(0, 6);

  return (
    <div className="space-y-6 min-w-0">
      {/* Editorial Campus Overview Header with Real Photography */}
      <Card className="overflow-hidden">
        <div className="grid lg:grid-cols-12">
          <div className="flex flex-col justify-between p-5 sm:p-6 lg:col-span-7">
            <div>
              <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                <span className="inline-flex items-center gap-1.5 font-medium text-zinc-800 dark:text-zinc-200">
                  <span className="h-2 w-2 rounded-full bg-emerald-600" />
                  {institution?.academic_cycle || "2026–27 Placement Cycle"}
                </span>
                <span>·</span>
                <span>{kpis.quality_repairs} ETL repairs audited</span>
                {onOpenCollegeModal && (
                  <>
                    <span>·</span>
                    <button
                      type="button"
                      onClick={onOpenCollegeModal}
                      className="font-medium text-zinc-700 underline decoration-zinc-300 underline-offset-2 hover:text-zinc-950 dark:text-zinc-300 dark:hover:text-white"
                    >
                      Setup College
                    </button>
                  </>
                )}
              </div>

              <h2 className="mt-2.5 text-xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50 sm:text-2xl">
                {institution?.college_name || "Campus Placement & Seat Allocation Overview"}
              </h2>
              <p className="mt-1.5 max-w-xl text-sm leading-relaxed text-zinc-600 dark:text-zinc-400">
                Managing {kpis.total_students} eligible students across {kpis.total_openings} openings (
                {kpis.total_seats} seats) with real-time eligibility auditing and exact flow matching.
              </p>

              {/* Partner Company Logos Row */}
              <div className="mt-4 flex flex-wrap items-center gap-2">
                {partnerSample.map((op) => (
                  <button
                    key={op.opening_id}
                    type="button"
                    onClick={() => onSelectOpening(op.opening_id)}
                    className="inline-flex items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50/70 px-2.5 py-1 text-xs font-medium text-zinc-700 transition hover:border-zinc-300 hover:bg-white dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:border-zinc-700"
                  >
                    <CompanyLogo
                      orgName={op.org_name}
                      logoUrl={op.logo_url}
                      brandColor={op.brand_color}
                      kind={op.kind}
                      size="sm"
                    />
                    <span>{op.org_name}</span>
                  </button>
                ))}
              </div>
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-zinc-200 pt-4 dark:border-zinc-800">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onOpenLab}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
                >
                  Open Matching Lab
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={onOpenDataStudio}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3.5 py-2 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                >
                  <Globe2 className="h-3.5 w-3.5 text-zinc-500" />
                  Import Online Dataset
                </button>
              </div>
              <div className="flex items-center gap-2">
                <label htmlFor="dash-algo" className="text-xs text-zinc-500 dark:text-zinc-400">
                  Solver:
                </label>
                <AlgorithmSelect id="dash-algo" value={algorithm} onChange={onAlgorithmChange} />
              </div>
            </div>
          </div>

          <div className="relative min-h-[210px] border-t border-zinc-200 lg:col-span-5 lg:border-l lg:border-t-0 dark:border-zinc-800">
            <img
              src="/images/campus-banner.jpg"
              alt="Engineering university campus courtyard"
              className="h-full w-full object-cover"
            />
            <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/70 via-black/30 to-transparent px-4 py-3 text-white">
              <div className="text-xs font-medium">
                {institution?.coordinator_name
                  ? `${institution.college_short} · ${institution.coordinator_name}`
                  : "Career Development & Placement Cell"}
              </div>
              <div className="text-[11px] text-white/80">
                {category} · {kpis.placed_count} of {kpis.kind_seats} seats filled ({kpis.seat_utilization_pct}%)
              </div>
            </div>
          </div>
        </div>
      </Card>

      {/* Unified 4-Cell KPI Strip (Stripe/Vercel style) */}
      <Card className="grid divide-y divide-zinc-200 sm:grid-cols-2 sm:divide-y-0 sm:divide-x xl:grid-cols-4 dark:divide-zinc-800">
        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">Students Cleaned</div>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums">
            {kpis.total_students}
          </div>
          <div className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            Across {branches.length} normalized branches
          </div>
        </div>
        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
            {category} Openings
          </div>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums">
            {kpis.kind_openings}{" "}
            <span className="text-sm font-normal text-zinc-500">({kpis.kind_seats} seats)</span>
          </div>
          <div className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            {kpis.total_openings} total openings / {kpis.total_seats} seats
          </div>
        </div>
        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
            {category} Placed
          </div>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums text-emerald-700 dark:text-emerald-400">
            {kpis.placed_count}{" "}
            <span className="text-sm font-normal text-zinc-500">({kpis.placement_rate_pct}%)</span>
          </div>
          <div className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            {kpis.seat_utilization_pct}% of {category.toLowerCase()} seats filled
          </div>
        </div>
        <div className="p-4 sm:p-5">
          <div className="text-xs font-medium text-zinc-500 dark:text-zinc-400">
            Preference &amp; Stability
          </div>
          <div className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums">
            {kpis.avg_rank !== null ? `Avg #${kpis.avg_rank.toFixed(2)}` : "—"}
          </div>
          <div className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
            {kpis.top_choice} top-1 choices · {kpis.blocking_pairs} blocking pairs
          </div>
        </div>
      </Card>

      {/* Multi-category Summary */}
      <div className="grid gap-4 md:grid-cols-3">
        {category_summary.map((cat) => (
          <Card
            key={cat.kind}
            className={`p-4 ${
              cat.kind === category ? "border-zinc-900 dark:border-zinc-300" : ""
            }`}
          >
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold tracking-wide text-zinc-800 dark:text-zinc-200">
                {cat.kind}
              </span>
              <span className="font-mono text-xs text-zinc-500 tabular-nums">
                {cat.placed} / {cat.seats} seats
              </span>
            </div>
            <div className="mt-2.5 flex items-baseline justify-between">
              <span className="text-xl font-semibold tabular-nums">{cat.rate_pct}%</span>
              <span className="text-xs text-zinc-500 dark:text-zinc-400">
                {cat.openings} openings · {cat.top_choice} #1 picks
              </span>
            </div>
            <div className="mt-2.5 h-1.5 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800">
              <div
                className="h-full rounded-full bg-emerald-600 dark:bg-emerald-500 transition-all"
                style={{ width: `${Math.min(100, cat.seats ? (100 * cat.placed) / cat.seats : 0)}%` }}
              />
            </div>
          </Card>
        ))}
      </div>

      {/* Charts Row */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                Opening Seat Fill Rate ({category})
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Filled vs capacity across all {opening_fill_rates.length} openings
              </p>
            </div>
            <Badge tone="slate">{algorithm}</Badge>
          </div>
          <div className="h-80 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={opening_fill_rates}
                margin={{ top: 8, right: 12, left: 0, bottom: 52 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#a1a1aa" opacity={0.25} />
                <XAxis
                  dataKey="org_name"
                  angle={-35}
                  textAnchor="end"
                  interval={0}
                  height={64}
                  tick={{ fontSize: 10, fill: "#71717a" }}
                />
                <YAxis tick={{ fontSize: 11, fill: "#71717a" }} unit="%" domain={[0, 100]} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#18181b",
                    borderColor: "#3f3f46",
                    borderRadius: "8px",
                    color: "#fafafa",
                    fontSize: "12px",
                  }}
                  formatter={(value: number, _name, item) => [
                    `${value}% (${item.payload.filled}/${item.payload.capacity} seats)`,
                    "Fill Rate",
                  ]}
                />
                <Bar dataKey="fill_pct" radius={[4, 4, 0, 0]}>
                  {opening_fill_rates.map((entry) => (
                    <Cell
                      key={entry.opening_id}
                      fill={
                        entry.fill_pct >= 100
                          ? "#059669"
                          : entry.fill_pct >= 50
                            ? "#0284c7"
                            : "#d97706"
                      }
                    />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-5">
          <div className="mb-4 flex items-center justify-between">
            <div>
              <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                Branch-wise Placement Breakdown ({category})
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Placed vs unplaced students per normalized academic branch
              </p>
            </div>
            <Badge tone="slate">{branches.length} Branches</Badge>
          </div>
          <div className="h-80 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={branch_placement} margin={{ top: 8, right: 12, left: 0, bottom: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#a1a1aa" opacity={0.25} />
                <XAxis dataKey="branch" tick={{ fontSize: 11, fill: "#71717a" }} />
                <YAxis tick={{ fontSize: 11, fill: "#71717a" }} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#18181b",
                    borderColor: "#3f3f46",
                    borderRadius: "8px",
                    color: "#fafafa",
                    fontSize: "12px",
                  }}
                />
                <Legend wrapperStyle={{ fontSize: "12px" }} />
                <Bar dataKey="placed" name="Placed" stackId="a" fill="#059669" />
                <Bar dataKey="unplaced" name="Unplaced" stackId="a" fill="#a1a1aa" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      {/* Seat Capacity Matrix + Unplaced Students */}
      <div className="grid gap-6 xl:grid-cols-12">
        <Card className="min-w-0 p-4 sm:p-5 xl:col-span-5">
          <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
            Opening Capacity Matrix ({category})
          </h3>
          <p className="mb-3 text-xs text-zinc-500 dark:text-zinc-400">
            Click any opening to inspect applicants ranked by company score
          </p>
          <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
            {opening_fill_rates.map((op) => (
              <button
                key={op.opening_id}
                type="button"
                onClick={() => onSelectOpening(op.opening_id)}
                className="flex w-full items-center justify-between gap-3 rounded-lg border border-zinc-200 px-3 py-2.5 text-left transition hover:border-zinc-300 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:border-zinc-700 dark:hover:bg-zinc-900"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <CompanyLogo
                    orgName={op.org_name}
                    logoUrl={op.logo_url}
                    brandColor={op.brand_color}
                    kind={op.kind}
                    size="sm"
                  />
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-xs font-semibold text-zinc-950 dark:text-zinc-100">
                        {op.org_name}
                      </span>
                      {op.package_display && (
                        <span className="rounded border border-zinc-200 bg-zinc-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-zinc-600 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300">
                          {op.package_display}
                        </span>
                      )}
                    </div>
                    <div className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                      Min CGPA {op.min_cgpa.toFixed(1)} · Max BL {op.max_backlogs === 99 ? "Any" : op.max_backlogs}
                      {op.location ? ` · ${op.location}` : ""}
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2 sm:gap-3">
                  <div className="hidden sm:block">
                    <SeatDots filled={op.filled} capacity={op.capacity} />
                  </div>
                  <span className="w-10 text-right font-mono text-xs font-semibold tabular-nums">
                    {op.filled}/{op.capacity}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </Card>

        <Card className="min-w-0 p-4 sm:p-5 xl:col-span-7">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                Unplaced Students ({filteredUnplaced.length})
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Students without a seat in {category} under {algorithm}. Click a row for diagnostics.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search roll or name..."
                aria-label="Search unplaced students"
                className="rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs focus:border-zinc-400 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900"
              />
              <select
                value={branchFilter}
                onChange={(e) => setBranchFilter(e.target.value)}
                aria-label="Filter unplaced students by branch"
                className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-900"
              >
                <option value="ALL">All Branches</option>
                {branches.map((b) => (
                  <option key={b} value={b}>
                    {b}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {filteredUnplaced.length === 0 ? (
            <EmptyState
              title="No matching unplaced students"
              description="Try clearing your search or branch filter."
            />
          ) : (
            <div className="max-h-96 overflow-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
              <table className="min-w-[500px] w-full text-left text-xs">
                <thead className="sticky top-0 bg-zinc-50 text-[11px] font-medium text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400">
                  <tr>
                    <th className="px-3 py-2.5">Student</th>
                    <th className="px-3 py-2.5">Branch</th>
                    <th className="px-3 py-2.5 text-right">CGPA</th>
                    <th className="px-3 py-2.5 text-right">Backlogs</th>
                    <th className="px-3 py-2.5 text-right">Eligible Edges</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                  {filteredUnplaced.map((st) => (
                    <tr
                      key={st.student_id}
                      onClick={() => onSelectStudent(st.student_id)}
                      className="cursor-pointer transition hover:bg-zinc-50 dark:hover:bg-zinc-900/60"
                    >
                      <td className="px-3 py-2">
                        <div className="flex items-center gap-2.5">
                          <StudentAvatar name={st.name} studentId={st.student_id} size="xs" />
                          <div>
                            <div className="font-medium text-zinc-950 dark:text-zinc-100">{st.name}</div>
                            <div className="font-mono text-[10px] text-zinc-500">{st.roll_no}</div>
                          </div>
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        <Badge tone="slate">{st.branch}</Badge>
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        {st.cgpa.toFixed(2)}
                        {st.cgpa_imputed ? "*" : ""}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">{st.backlogs}</td>
                      <td className="px-3 py-2 text-right">
                        {st.eligible_edges === 0 ? (
                          <Badge tone="rose">
                            <ShieldAlert className="h-3 w-3" /> 0 edges
                          </Badge>
                        ) : (
                          <Badge tone="amber">{st.eligible_edges} edges</Badge>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
