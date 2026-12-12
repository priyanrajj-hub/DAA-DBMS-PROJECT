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
import { Award, Briefcase, CheckCircle2, Layers, ShieldAlert, Sparkles, Users } from "lucide-react";
import { api } from "../api/client";
import { Bipartite3DHero } from "../components/Bipartite3DHero";
import { CompanyLogo } from "../components/CompanyLogo";
import {
  AlgorithmSelect,
  Badge,
  Card,
  EmptyState,
  ErrorState,
  KpiCard,
  LoadingState,
  SeatDots,
} from "../components/UiPrimitives";
import type { AlgorithmName, CategoryKind, DashboardResponse } from "../types/api";

export function DashboardPage({
  category,
  algorithm,
  onAlgorithmChange,
  onSelectStudent,
  onSelectOpening,
  onOpenLab,
  onOpenDataStudio,
}: {
  category: CategoryKind;
  algorithm: AlgorithmName;
  onAlgorithmChange: (alg: AlgorithmName) => void;
  onSelectStudent: (studentId: number) => void;
  onSelectOpening: (openingId: number) => void;
  onOpenLab: () => void;
  onOpenDataStudio: () => void;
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

  return (
    <div className="space-y-6">
      {/* Control strip */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="indigo">{category} Snapshot</Badge>
          <Badge tone="emerald">
            <Sparkles className="h-3 w-3" /> {kpis.quality_repairs} ETL Repairs Logged
          </Badge>
        </div>
        <div className="flex items-center gap-2">
          <label htmlFor="dash-algo" className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Active Algorithm:
          </label>
          <AlgorithmSelect id="dash-algo" value={algorithm} onChange={onAlgorithmChange} />
        </div>
      </div>

      {/* Interactive 3D Bipartite Topology Hero */}
      <Bipartite3DHero
        data={data}
        category={category}
        onOpenLab={onOpenLab}
        onOpenDataStudio={onOpenDataStudio}
      />

      {/* Executive KPIs */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Students Cleaned"
          value={kpis.total_students}
          subtext={`Across ${branches.length} branches (3NF SQLite)`}
          icon={<Users className="h-5 w-5" />}
          accent="indigo"
        />
        <KpiCard
          label={`${category} Openings`}
          value={`${kpis.kind_openings} (${kpis.kind_seats} seats)`}
          subtext={`${kpis.total_openings} total openings / ${kpis.total_seats} total seats`}
          icon={<Briefcase className="h-5 w-5" />}
          accent="cyan"
        />
        <KpiCard
          label={`${category} Placed`}
          value={`${kpis.placed_count} (${kpis.placement_rate_pct}%)`}
          subtext={`${kpis.seat_utilization_pct}% of ${category.toLowerCase()} seats filled`}
          icon={<CheckCircle2 className="h-5 w-5" />}
          accent="emerald"
        />
        <KpiCard
          label="Preference & Stability"
          value={kpis.avg_rank !== null ? `Avg #${kpis.avg_rank.toFixed(2)}` : "—"}
          subtext={`${kpis.top_choice} top-1 choices · ${kpis.blocking_pairs} blocking pairs`}
          icon={<Award className="h-5 w-5" />}
          accent="amber"
        />
      </div>

      {/* Multi-category quick summary */}
      <div className="grid gap-4 md:grid-cols-3">
        {category_summary.map((cat) => (
          <Card
            key={cat.kind}
            className={`p-4 transition ${
              cat.kind === category ? "ring-2 ring-indigo-500/60" : ""
            }`}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-indigo-500" />
                <span className="text-xs font-bold tracking-wide text-slate-700 dark:text-slate-200">
                  {cat.kind}
                </span>
              </div>
              <Badge tone={cat.kind === category ? "indigo" : "slate"}>
                {cat.placed} / {cat.seats} seats
              </Badge>
            </div>
            <div className="mt-3 flex items-baseline justify-between">
              <span className="text-xl font-bold tabular-nums">{cat.rate_pct}%</span>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {cat.openings} openings · {cat.top_choice} #1 picks
              </span>
            </div>
            <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
              <div
                className="h-full rounded-full bg-gradient-to-r from-indigo-500 to-emerald-500 transition-all"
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
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Opening Seat Fill Rate ({category})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Filled vs capacity across all {opening_fill_rates.length} openings
              </p>
            </div>
            <Badge tone="emerald">{algorithm}</Badge>
          </div>
          <div className="h-80 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={opening_fill_rates}
                margin={{ top: 8, right: 12, left: 0, bottom: 52 }}
              >
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.25} />
                <XAxis
                  dataKey="org_name"
                  angle={-35}
                  textAnchor="end"
                  interval={0}
                  height={64}
                  tick={{ fontSize: 10, fill: "#94a3b8" }}
                />
                <YAxis tick={{ fontSize: 11, fill: "#94a3b8" }} unit="%" domain={[0, 100]} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#0f172a",
                    borderColor: "#334155",
                    borderRadius: "12px",
                    color: "#f8fafc",
                    fontSize: "12px",
                  }}
                  formatter={(value: number, _name, item) => [
                    `${value}% (${item.payload.filled}/${item.payload.capacity} seats)`,
                    "Fill Rate",
                  ]}
                />
                <Bar dataKey="fill_pct" radius={[6, 6, 0, 0]}>
                  {opening_fill_rates.map((entry) => (
                    <Cell
                      key={entry.opening_id}
                      fill={
                        entry.fill_pct >= 100
                          ? "#10b981"
                          : entry.fill_pct >= 50
                            ? "#6366f1"
                            : "#f59e0b"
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
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Branch-wise Placement Breakdown ({category})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Placed vs unplaced students per normalized academic branch
              </p>
            </div>
            <Badge tone="cyan">{branches.length} Branches</Badge>
          </div>
          <div className="h-80 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={branch_placement} margin={{ top: 8, right: 12, left: 0, bottom: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.25} />
                <XAxis dataKey="branch" tick={{ fontSize: 11, fill: "#94a3b8" }} />
                <YAxis tick={{ fontSize: 11, fill: "#94a3b8" }} />
                <Tooltip
                  contentStyle={{
                    backgroundColor: "#0f172a",
                    borderColor: "#334155",
                    borderRadius: "12px",
                    color: "#f8fafc",
                    fontSize: "12px",
                  }}
                />
                <Legend wrapperStyle={{ fontSize: "12px" }} />
                <Bar dataKey="placed" name="Placed" stackId="a" fill="#10b981" radius={[0, 0, 0, 0]} />
                <Bar dataKey="unplaced" name="Unplaced" stackId="a" fill="#475569" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      {/* Seat Capacity Grid + Unplaced Students */}
      <div className="grid gap-6 xl:grid-cols-12">
        <Card className="p-5 xl:col-span-5">
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            Opening Capacity Matrix ({category})
          </h2>
          <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">
            Click any opening to inspect applicants ranked by company score
          </p>
          <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
            {opening_fill_rates.map((op) => (
              <button
                key={op.opening_id}
                type="button"
                onClick={() => onSelectOpening(op.opening_id)}
                className="flex w-full items-center justify-between gap-3 rounded-xl border border-slate-200 px-3 py-2.5 text-left transition hover:border-indigo-500/50 hover:bg-indigo-500/5 dark:border-slate-800"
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
                      <span className="truncate text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {op.org_name}
                      </span>
                      {op.package_display && (
                        <span className="rounded bg-indigo-500/10 px-1.5 py-0.5 font-mono text-[9px] font-semibold text-indigo-500 dark:text-indigo-300">
                          {op.package_display}
                        </span>
                      )}
                    </div>
                    <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                      Min CGPA {op.min_cgpa.toFixed(1)} · Max BL {op.max_backlogs === 99 ? "Any" : op.max_backlogs}
                      {op.location ? ` · ${op.location}` : ""}
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <SeatDots filled={op.filled} capacity={op.capacity} />
                  <span className="w-11 text-right font-mono text-xs font-semibold tabular-nums">
                    {op.filled}/{op.capacity}
                  </span>
                </div>
              </button>
            ))}
          </div>
        </Card>

        <Card className="p-5 xl:col-span-7">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                Unplaced Students ({filteredUnplaced.length})
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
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
                className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs focus:border-indigo-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900"
              />
              <select
                value={branchFilter}
                onChange={(e) => setBranchFilter(e.target.value)}
                aria-label="Filter unplaced students by branch"
                className="rounded-xl border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs dark:border-slate-700 dark:bg-slate-900"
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
            <div className="max-h-96 overflow-auto rounded-xl border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 bg-slate-100 text-[11px] font-semibold uppercase tracking-wider text-slate-600 dark:bg-slate-900 dark:text-slate-400">
                  <tr>
                    <th className="px-3 py-2.5">Roll No</th>
                    <th className="px-3 py-2.5">Name</th>
                    <th className="px-3 py-2.5">Branch</th>
                    <th className="px-3 py-2.5 text-right">CGPA</th>
                    <th className="px-3 py-2.5 text-right">Backlogs</th>
                    <th className="px-3 py-2.5 text-right">Eligible Edges</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80">
                  {filteredUnplaced.map((st) => (
                    <tr
                      key={st.student_id}
                      onClick={() => onSelectStudent(st.student_id)}
                      className="cursor-pointer transition hover:bg-indigo-500/5"
                    >
                      <td className="px-3 py-2 font-mono font-semibold text-indigo-600 dark:text-indigo-400">
                        {st.roll_no}
                      </td>
                      <td className="px-3 py-2 font-medium">{st.name}</td>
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
