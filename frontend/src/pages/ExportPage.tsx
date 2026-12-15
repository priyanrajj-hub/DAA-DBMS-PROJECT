import { useCallback, useEffect, useState } from "react";
import { Archive, Download, FileSpreadsheet, Printer, ShieldAlert } from "lucide-react";
import { api, downloadAuthenticatedFile, isAuthHttpError } from "../api/client";
import { useToast } from "../components/Toast";
import { AlgorithmSelect, Badge, Card, ErrorState, LoadingState } from "../components/UiPrimitives";
import { CATEGORIES, type AlgorithmName } from "../types/api";

export function ExportPage({
  algorithm,
  onAlgorithmChange,
  onOpenAuth,
}: {
  algorithm: AlgorithmName;
  onAlgorithmChange: (alg: AlgorithmName) => void;
  onOpenAuth?: () => void;
}) {
  const { pushToast } = useToast();
  const [report, setReport] = useState<Awaited<ReturnType<typeof api.getExportReportData>> | null>(null);
  const [selectedShortlistOid, setSelectedShortlistOid] = useState<number>(1);
  const [loading, setLoading] = useState(true);
  const [authBlocked, setAuthBlocked] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadReport = useCallback(async () => {
    setLoading(true);
    setError(null);
    setAuthBlocked(false);
    try {
      const res = await api.getExportReportData(algorithm);
      setReport(res);
      if (res.openings.length > 0 && !res.openings.some((o) => o.opening_id === selectedShortlistOid)) {
        setSelectedShortlistOid(res.openings[0].opening_id);
      }
    } catch (err) {
      if (isAuthHttpError(err)) {
        setAuthBlocked(true);
        setError(err instanceof Error ? err.message : "Admin authentication required.");
      } else {
        setError(err instanceof Error ? err.message : "Failed to load export data.");
      }
    } finally {
      setLoading(false);
    }
  }, [algorithm, selectedShortlistOid]);

  const handleDownload = async (url: string, fallback: string) => {
    try {
      await downloadAuthenticatedFile(url, fallback);
    } catch (err) {
      pushToast("error", "Download Failed", err instanceof Error ? err.message : "Could not download file.");
    }
  };

  useEffect(() => {
    void loadReport();
  }, [loadReport]);

  if (loading) return <LoadingState label="Preparing allocation report & CSV exports..." />;
  if (authBlocked) {
    return (
      <Card className="p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-3">
            <ShieldAlert className="mt-0.5 h-5 w-5 text-amber-600 dark:text-amber-400" />
            <div>
              <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                Admin Sign-In Required for Exports
              </h2>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                Allocation rosters, HR shortlists, and drive backups contain student records and require an authenticated administrator account.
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

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {(["ALL", ...CATEGORIES] as const).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => void handleDownload(`/api/export/csv?kind=${k}&algorithm=${algorithm}`, `allociq_${k.toLowerCase()}_${algorithm}.csv`)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3.5 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                <Download className="h-3.5 w-3.5 text-emerald-600" />
                Download {k} CSV
              </button>
            ))}
            <button
              type="button"
              onClick={() => void handleDownload("/api/export/snapshot.json", "allociq_drive_snapshot.json")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-3.5 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
            >
              <Archive className="h-3.5 w-3.5 text-zinc-600 dark:text-zinc-300" />
              Drive Backup JSON
            </button>
          </div>

          {report.openings.length > 0 && (
            <div className="flex flex-wrap items-center gap-2 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-1.5 dark:border-zinc-800 dark:bg-zinc-900">
              <FileSpreadsheet className="h-3.5 w-3.5 text-zinc-500" />
              <select
                aria-label="Select opening for HR shortlist export"
                value={selectedShortlistOid}
                onChange={(e) => setSelectedShortlistOid(Number(e.target.value))}
                className="max-w-[200px] bg-transparent text-xs font-medium text-zinc-800 focus:outline-none dark:text-zinc-200"
              >
                {report.openings.map((o) => (
                  <option key={o.opening_id} value={o.opening_id} className="dark:bg-zinc-900">
                    {o.org_name} ({o.kind})
                  </option>
                ))}
              </select>
              <button
                type="button"
                onClick={() => void handleDownload(`/api/export/shortlist/${selectedShortlistOid}?algorithm=${algorithm}`, `shortlist_${selectedShortlistOid}.csv`)}
                className="inline-flex items-center gap-1 rounded-md bg-zinc-900 px-2.5 py-1 text-[11px] font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900"
              >
                <Download className="h-3 w-3" />
                HR Shortlist CSV
              </button>
            </div>
          )}
        </div>
      </Card>

      <Card className="print-card p-6 sm:p-8">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-zinc-200 pb-5 dark:border-zinc-800">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
              {report.institution.college_name} · {report.institution.academic_cycle}
            </div>
            <h2 className="mt-1 text-2xl font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
              Official Allocation Report — {report.algorithm}
            </h2>
            <p className="mt-1 text-xs text-zinc-500">
              Coordinated by {report.institution.coordinator_name} ({report.institution.coordinator_email}) · Policy:{" "}
              {report.institution.one_offer_policy === "PER_CATEGORY" ? "1 Seat per Category" : "Single Offer"}
            </p>
          </div>
          <div className="text-right text-xs text-zinc-500">
            <div>Students: <strong className="font-mono">{report.summary.total_students}</strong></div>
            <div>Openings: <strong className="font-mono">{report.summary.total_openings}</strong></div>
            <div>Total Seats: <strong className="font-mono">{report.summary.total_seats}</strong></div>
            <div>Seats Filled: <strong className="font-mono">{report.summary.total_allocations_in_view}</strong></div>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
          <span className="font-medium text-zinc-500">Offer Responses:</span>
          <Badge tone="emerald">Accepted: {report.offer_summary.ACCEPTED ?? 0}</Badge>
          <Badge tone="slate">Pending: {report.offer_summary.PENDING ?? 0}</Badge>
          <Badge tone="amber">Hold: {report.offer_summary.HOLD ?? 0}</Badge>
          <Badge tone="rose">Declined: {report.offer_summary.DECLINED ?? 0}</Badge>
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
                  <th className="px-3 py-2">Offer Status</th>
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
                    <td className="px-3 py-1.5">
                      <Badge
                        tone={
                          row.offer_status === "ACCEPTED"
                            ? "emerald"
                            : row.offer_status === "DECLINED"
                              ? "rose"
                              : row.offer_status === "HOLD"
                                ? "amber"
                                : "slate"
                        }
                      >
                        {row.offer_status}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        <div className="mt-8 flex flex-wrap items-end justify-between gap-4 border-t border-zinc-200 pt-5 text-xs text-zinc-500 dark:border-zinc-800">
          <div>
            <div>Verified by AllocIQ 3NF Capacity Engine</div>
            <div className="mt-0.5 text-[11px]">
              {report.institution.college_name} · {report.institution.academic_cycle}
            </div>
          </div>
          <div className="text-right">
            <div className="font-semibold text-zinc-800 dark:text-zinc-200">
              {report.institution.coordinator_name}
            </div>
            <div className="text-[11px]">{report.institution.coordinator_email}</div>
          </div>
        </div>
      </Card>
    </div>
  );
}
