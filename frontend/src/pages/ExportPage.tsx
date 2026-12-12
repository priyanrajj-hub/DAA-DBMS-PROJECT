import { useCallback, useEffect, useState } from "react";
import { Download, Printer } from "lucide-react";
import { api } from "../api/client";
import { AlgorithmSelect, Badge, Card, ErrorState, LoadingState } from "../components/UiPrimitives";
import { CATEGORIES, type AlgorithmName } from "../types/api";

export function ExportPage({
  algorithm,
  onAlgorithmChange,
}: {
  algorithm: AlgorithmName;
  onAlgorithmChange: (alg: AlgorithmName) => void;
}) {
  const [report, setReport] = useState<Awaited<ReturnType<typeof api.getExportReportData>> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getExportReportData(algorithm);
      setReport(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load export data.");
    } finally {
      setLoading(false);
    }
  }, [algorithm]);

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  if (loading) return <LoadingState label="Preparing allocation report & CSV exports..." />;
  if (error || !report) return <ErrorState message={error ?? "Missing report"} onRetry={loadReport} />;

  return (
    <div className="space-y-6">
      <Card className="p-5 no-print">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold text-zinc-950 dark:text-zinc-50">
              Export Allocations &amp; Printable Report
            </h2>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Download normalized CSV rosters per category or print/save the executive report as a PDF.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <AlgorithmSelect value={algorithm} onChange={onAlgorithmChange} id="export-algo" />
            <button
              type="button"
              onClick={() => window.print()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900"
            >
              <Printer className="h-3.5 w-3.5" />
              Print / Save as PDF
            </button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {(["ALL", ...CATEGORIES] as const).map((k) => (
            <a
              key={k}
              href={`/api/export/csv?kind=${k}&algorithm=${algorithm}`}
              download
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3.5 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <Download className="h-3.5 w-3.5 text-emerald-600" />
              Download {k} CSV
            </a>
          ))}
        </div>
      </Card>

      <Card className="print-card p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-zinc-200 pb-5 dark:border-zinc-800">
          <div>
            <div className="text-xs font-medium text-zinc-500">
              AllocIQ Placement &amp; Allocation Report
            </div>
            <h2 className="mt-1 text-2xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
              Executive Allocation Summary — {report.algorithm}
            </h2>
            <p className="mt-1 text-xs text-zinc-500">
              Generated from normalized 3NF SQLite database (<code className="font-mono">data/placement.db</code>)
            </p>
          </div>
          <div className="text-right text-xs text-zinc-500">
            <div>Students: <strong className="font-mono">{report.summary.total_students}</strong></div>
            <div>Openings: <strong className="font-mono">{report.summary.total_openings}</strong></div>
            <div>Total Seats: <strong className="font-mono">{report.summary.total_seats}</strong></div>
            <div>Seats Filled: <strong className="font-mono">{report.summary.total_allocations_in_view}</strong></div>
          </div>
        </div>

        <div className="mt-6 grid gap-4 md:grid-cols-3">
          {report.branch_stats.map((cat) => (
            <div
              key={cat.kind}
              className="rounded-lg border border-zinc-200 p-4 dark:border-zinc-800"
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold">{cat.kind}</span>
                <Badge tone="emerald">{cat.matched} seated</Badge>
              </div>
              <table className="mt-3 w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-zinc-200 text-[10px] uppercase text-zinc-500 dark:border-zinc-800">
                    <th className="py-1">Branch</th>
                    <th className="py-1 text-right">Placed</th>
                    <th className="py-1 text-right">%</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 font-mono text-[11px] dark:divide-zinc-800/60">
                  {cat.branches.map((b) => (
                    <tr key={b.branch}>
                      <td className="py-1 font-semibold">{b.branch}</td>
                      <td className="py-1 text-right">{b.placed}/{b.students}</td>
                      <td className="py-1 text-right">{b.placed_pct}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>

        <div className="mt-6">
          <h3 className="mb-3 text-sm font-semibold text-zinc-950 dark:text-zinc-50">
            Complete Allocation Roster ({report.allocations.length} seats assigned)
          </h3>
          <div className="overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
            <table className="w-full text-left text-xs">
              <thead className="bg-zinc-50 text-[11px] font-medium text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400">
                <tr>
                  <th className="px-3 py-2">Category</th>
                  <th className="px-3 py-2">Roll No</th>
                  <th className="px-3 py-2">Student Name</th>
                  <th className="px-3 py-2">Branch</th>
                  <th className="px-3 py-2 text-right">CGPA</th>
                  <th className="px-3 py-2">Assigned Organization / Guide</th>
                  <th className="px-3 py-2 text-center">Pref Rank</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {report.allocations.map((row, idx) => (
                  <tr key={`${row.kind}-${row.roll_no}-${idx}`}>
                    <td className="px-3 py-1.5 font-mono text-[11px]">{row.kind}</td>
                    <td className="px-3 py-1.5 font-mono font-semibold">{row.roll_no}</td>
                    <td className="px-3 py-1.5">{row.name}</td>
                    <td className="px-3 py-1.5">{row.branch}</td>
                    <td className="px-3 py-1.5 text-right font-mono tabular-nums">{row.cgpa.toFixed(2)}</td>
                    <td className="px-3 py-1.5 font-medium">
                      {row.org_name}
                      {row.is_manual_override === 1 && (
                        <span className="ml-1.5 text-[10px] font-semibold text-amber-600">(Override)</span>
                      )}
                    </td>
                    <td className="px-3 py-1.5 text-center font-mono">
                      {row.pref_rank ? `#${row.pref_rank}` : "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </Card>
    </div>
  );
}
