import { useCallback, useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Play } from "lucide-react";
import { api } from "../api/client";
import { useToast } from "../components/Toast";
import { Badge, Card, ErrorState, LoadingState } from "../components/UiPrimitives";
import { ALGORITHMS, type BenchmarkRow, type CategoryKind, type CompareResponse } from "../types/api";

const ALGO_LINE_COLORS: Record<string, string> = {
  Greedy: "#71717a",
  GaleShapley: "#d97706",
  Dinic: "#059669",
  FordFulkerson: "#0284c7",
  EdmondsKarp: "#18181b",
  MinCostMaxFlow: "#e11d48",
};

export function ComparePage({ category }: { category: CategoryKind }) {
  const { pushToast } = useToast();
  const [data, setData] = useState<CompareResponse | null>(null);
  const [bench, setBench] = useState<BenchmarkRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [benchRunning, setBenchRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [cmpRes, benchRes] = await Promise.all([api.getCompare(category), api.getBenchmark()]);
      setData(cmpRes);
      setBench(benchRes.series);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load comparison data.");
    } finally {
      setLoading(false);
    }
  }, [category]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleRerunBenchmark = async () => {
    setBenchRunning(true);
    try {
      const res = await api.runBenchmark();
      setBench(res.series);
      pushToast("success", "Scalability benchmark updated", "Measured 6 algorithms across 100 to 3,200 students.");
    } catch (err) {
      pushToast("error", "Benchmark failed", err instanceof Error ? err.message : "Failed");
    } finally {
      setBenchRunning(false);
    }
  };

  if (loading) return <LoadingState label="Comparing all 6 allocation algorithms..." />;
  if (error || !data) return <ErrorState message={error ?? "No data"} onRetry={loadData} />;

  const complexityMap = Object.fromEntries(ALGORITHMS.map((a) => [a.id, a.complexity]));
  const maxMatched = Math.max(...data.algorithms.map((a) => a.matched), 0);

  return (
    <div className="space-y-6">
      <Card className="border-l-4 border-l-emerald-600 p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
            Algorithmic Trade-off Insight ({category})
          </h2>
          <Badge tone="slate">Summary</Badge>
        </div>
        <p className="mt-1.5 text-sm leading-relaxed text-zinc-600 dark:text-zinc-300">
          {data.insight}
        </p>
      </Card>

      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-4 dark:border-zinc-800">
          <div>
            <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
              Side-by-Side Comparison ({category})
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Metrics persisted in <code className="font-mono">v_algo_comparison</code>
            </p>
          </div>
          <Badge tone="emerald">Optimal Flow = {maxMatched} seats</Badge>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="bg-zinc-50 text-[11px] font-medium text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400">
              <tr>
                <th className="px-4 py-3">Algorithm</th>
                <th className="px-4 py-3">Complexity</th>
                <th className="px-4 py-3 text-right">Matched</th>
                <th className="px-4 py-3 text-right">Avg Rank</th>
                <th className="px-4 py-3 text-right">#1 Choices</th>
                <th className="px-4 py-3 text-right">Blocking Pairs</th>
                <th className="px-4 py-3 text-right">Augmentations</th>
                <th className="px-4 py-3 text-right">Runtime (ms)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {data.algorithms.map((row) => {
                const isOptimalSize = row.matched === maxMatched;
                const isStable = row.blocking_pairs === 0;
                return (
                  <tr key={row.algorithm} className="hover:bg-zinc-50 dark:hover:bg-zinc-900/50">
                    <td className="px-4 py-3 font-semibold text-zinc-950 dark:text-zinc-100">
                      <div className="flex items-center gap-2">
                        <span>{row.algorithm}</span>
                        {row.algorithm === "MinCostMaxFlow" && <Badge tone="indigo">Default</Badge>}
                      </div>
                    </td>
                    <td className="px-4 py-3 font-mono text-[11px] text-zinc-500">
                      {complexityMap[row.algorithm] ?? "—"}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-semibold tabular-nums">
                      <span className={isOptimalSize ? "text-emerald-700 dark:text-emerald-400" : ""}>
                        {row.matched}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      {row.avg_rank !== null ? row.avg_rank.toFixed(2) : "—"}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">{row.top_choice}</td>
                    <td className="px-4 py-3 text-right">
                      <Badge tone={isStable ? "emerald" : "amber"}>{row.blocking_pairs}</Badge>
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums text-zinc-500">
                      {row.augmentations ?? "—"}
                    </td>
                    <td className="px-4 py-3 text-right font-mono tabular-nums">
                      {row.runtime_ms.toFixed(3)} ms
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-2">
        <Card className="p-5">
          <h3 className="mb-3 text-sm font-semibold text-zinc-950 dark:text-zinc-50">
            Cardinality vs Stability Trade-off
          </h3>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.algorithms} margin={{ top: 8, right: 12, left: 0, bottom: 28 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#a1a1aa" opacity={0.25} />
                <XAxis
                  dataKey="algorithm"
                  interval={0}
                  angle={-14}
                  textAnchor="end"
                  height={44}
                  tick={{ fontSize: 10, fill: "#71717a" }}
                />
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
                <Bar dataKey="matched" name="Students Placed" fill="#059669" radius={[4, 4, 0, 0]} />
                <Bar dataKey="blocking_pairs" name="Blocking Pairs" fill="#d97706" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card className="p-5">
          <h3 className="mb-3 text-sm font-semibold text-zinc-950 dark:text-zinc-50">
            Preference Satisfaction (#1 Choices &amp; Avg Rank)
          </h3>
          <div className="h-72 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={data.algorithms} margin={{ top: 8, right: 12, left: 0, bottom: 28 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#a1a1aa" opacity={0.25} />
                <XAxis
                  dataKey="algorithm"
                  interval={0}
                  angle={-14}
                  textAnchor="end"
                  height={44}
                  tick={{ fontSize: 10, fill: "#71717a" }}
                />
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
                <Bar dataKey="top_choice" name="Got #1 Choice" fill="#18181b" radius={[4, 4, 0, 0]} />
                <Bar dataKey="avg_rank" name="Avg Preference Rank (lower better)" fill="#0284c7" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <Card className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
              Scalability Benchmark (100 → 3,200 Students, Log-Log Scale)
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Synthetic bipartite instances with openings = n / 8, degree = 6, capacity = 6. Demonstrates Dinic O(E·√V) scaling.
            </p>
          </div>
          <button
            type="button"
            disabled={benchRunning}
            onClick={handleRerunBenchmark}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
          >
            <Play className="h-3.5 w-3.5" />
            {benchRunning ? "Benchmarking up to 3,200..." : "Re-run Benchmark"}
          </button>
        </div>

        <div className="h-80 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={bench} margin={{ top: 10, right: 24, left: 10, bottom: 16 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#a1a1aa" opacity={0.25} />
              <XAxis
                dataKey="students"
                scale="log"
                type="number"
                domain={[100, 3200]}
                ticks={[100, 200, 400, 800, 1600, 3200]}
                tick={{ fontSize: 11, fill: "#71717a" }}
              />
              <YAxis
                scale="log"
                type="number"
                domain={["auto", "auto"]}
                tick={{ fontSize: 11, fill: "#71717a" }}
                unit=" ms"
              />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#18181b",
                  borderColor: "#3f3f46",
                  borderRadius: "8px",
                  color: "#fafafa",
                  fontSize: "12px",
                }}
                formatter={(v: number) => `${v} ms`}
                labelFormatter={(n) => `${n} students (${Number(n) * 6} edges)`}
              />
              <Legend wrapperStyle={{ fontSize: "12px" }} />
              {Object.entries(ALGO_LINE_COLORS).map(([alg, color]) => (
                <Line
                  key={alg}
                  type="monotone"
                  dataKey={alg}
                  stroke={color}
                  strokeWidth={2.2}
                  isAnimationActive={false}
                  dot={{ r: 3.5 }}
                  activeDot={{ r: 5.5 }}
                />
              ))}
            </LineChart>
          </ResponsiveContainer>
        </div>
      </Card>
    </div>
  );
}
