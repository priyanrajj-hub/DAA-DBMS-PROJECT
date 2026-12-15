import { useCallback, useEffect, useState } from "react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ArrowRight,
  CheckCircle2,
  Download,
  FileJson,
  FileSpreadsheet,
  Globe2,
  Play,
  RotateCcw,
  UploadCloud,
} from "lucide-react";
import { api, isAuthHttpError } from "../api/client";
import { useToast } from "../components/Toast";
import { Badge, Card, ErrorState, LoadingState } from "../components/UiPrimitives";
import type { DataPreviewResponse, DataStudioOverviewResponse } from "../types/api";

export function DataStudioPage({ onDataReloaded }: { onDataReloaded: () => void }) {
  const { pushToast } = useToast();
  const [overview, setOverview] = useState<DataStudioOverviewResponse | null>(null);
  const [preview, setPreview] = useState<DataPreviewResponse | null>(null);
  const [studentsFile, setStudentsFile] = useState<File | null>(null);
  const [openingsFile, setOpeningsFile] = useState<File | null>(null);
  const [loading, setLoading] = useState(true);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<"students" | "openings" | "logs">("students");
  const [onlyRepaired, setOnlyRepaired] = useState(true);
  const [presets, setPresets] = useState<{ id: string; label: string; description: string; source_url: string }[]>([]);
  const [selectedPreset, setSelectedPreset] = useState("kaggle_github");
  const [customStudentsUrl, setCustomStudentsUrl] = useState("");

  const loadOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [res, presetRes] = await Promise.all([api.getDataStudioOverview(), api.getOnlinePresets()]);
      setOverview(res);
      setPreview(res.preview);
      setPresets(presetRes.presets);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load Data Studio.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverview();
  }, [loadOverview]);

  const handlePreviewUploads = async (sFile: File | null, oFile: File | null) => {
    setWorking(true);
    try {
      const res = await api.previewUploads(sFile, oFile);
      setPreview(res);
      pushToast("info", "Preview updated", `${res.stats.unique_students} unique students & ${res.stats.repairs_count} repairs detected.`);
    } catch (err) {
      pushToast("error", "Preview failed", err instanceof Error ? err.message : "Invalid file format");
    } finally {
      setWorking(false);
    }
  };

  const handleCleanAndLoad = async () => {
    setWorking(true);
    try {
      const res = await api.cleanAndLoad(studentsFile, openingsFile);
      pushToast(
        "success",
        "Clean & Load completed",
        `Loaded ${res.etl_summary.stats.unique_students} students and executed ${res.algo_runs_created} algorithm runs.`
      );
      setStudentsFile(null);
      setOpeningsFile(null);
      await loadOverview();
      onDataReloaded();
    } catch (err) {
      pushToast("error", "Clean & Load failed", err instanceof Error ? err.message : "ETL failed");
    } finally {
      setWorking(false);
    }
  };

  const handleResetSynthetic = async () => {
    setWorking(true);
    try {
      const res = await api.resetSynthetic();
      setStudentsFile(null);
      setOpeningsFile(null);
      pushToast("success", "Synthetic dataset restored", `Seed 42 regenerated (${res.algo_runs_created} runs refreshed).`);
      await loadOverview();
      onDataReloaded();
    } catch (err) {
      pushToast("error", "Reset failed", err instanceof Error ? err.message : "Error resetting dataset");
    } finally {
      setWorking(false);
    }
  };

  const handleLoadOnline = async (previewOnly: boolean) => {
    setWorking(true);
    try {
      const res = await api.loadOnlineDataset({
        preset_id: customStudentsUrl.trim() ? null : selectedPreset,
        students_url: customStudentsUrl.trim() || null,
        preview_only: previewOnly,
      });
      if (previewOnly && res.preview) {
        setPreview(res.preview);
        pushToast("info", "Online dataset preview ready", `${res.source_label}: ${res.preview.stats.unique_students} students parsed.`);
      } else {
        pushToast("success", "Online dataset loaded into DB", `${res.source_label} cleaned and solved across 6 algorithms.`);
        await loadOverview();
        onDataReloaded();
      }
    } catch (err) {
      if (isAuthHttpError(err)) {
        pushToast("info", "Admin Sign-In Required", "Sign in as an admin via Career Hub to fetch or load online datasets.");
      } else {
        pushToast("error", "Online dataset load failed", err instanceof Error ? err.message : "Fetch error");
      }
    } finally {
      setWorking(false);
    }
  };

  if (loading) return <LoadingState label="Inspecting raw datasets and data-quality log..." />;
  if (error || !overview || !preview) return <ErrorState message={error ?? "Missing overview"} onRetry={loadOverview} />;

  const issueChartData = Object.entries(preview.issue_counts).map(([issue, count]) => ({
    issue: issue.replace(/_/g, " "),
    rawIssue: issue,
    count,
  }));

  const studentRows = preview.students_preview.filter((r) => !onlyRepaired || r.repairs.length > 0 || r.status !== "kept");

  return (
    <div className="space-y-6">
      <Card className="p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Badge tone="slate">Unstructured Data ETL Pipeline</Badge>
              {(studentsFile || openingsFile) && (
                <Badge tone="amber">Staged Upload Preview Active</Badge>
              )}
            </div>
            <h2 className="mt-2 text-base font-semibold text-zinc-950 dark:text-zinc-50">
              Messy Raw Files → 3NF Normalized Database
            </h2>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Repairs mixed CGPA/percentage formats, branch aliases, free-text resumes (boundary-safe regex),
              fuzzy company preferences (<code className="font-mono">difflib</code>), duplicates, and per-branch median imputation.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <a
              href="/api/data-studio/template/students.csv"
              download
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <Download className="h-3.5 w-3.5 text-emerald-600" />
              Students CSV Template
            </a>
            <a
              href="/api/data-studio/template/openings.json"
              download
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <Download className="h-3.5 w-3.5 text-sky-600" />
              Openings JSON Template
            </a>
            <button
              type="button"
              disabled={working}
              onClick={handleResetSynthetic}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3.5 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Seeded Data
            </button>
            <button
              type="button"
              disabled={working}
              onClick={handleCleanAndLoad}
              className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
            >
              <Play className="h-3.5 w-3.5" />
              {working ? "Cleaning & Running..." : "Clean & Load into DB"}
            </button>
          </div>
        </div>

        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-dashed border-zinc-300 bg-zinc-50/70 p-4 transition hover:border-zinc-400 dark:border-zinc-700 dark:bg-zinc-900/50">
            <div className="flex min-w-0 items-center gap-3">
              <div className="rounded-lg border border-zinc-200 bg-white p-2 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
                <FileSpreadsheet className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-zinc-950 dark:text-zinc-100">
                  {studentsFile ? studentsFile.name : "Upload students_raw.csv (optional)"}
                </div>
                <div className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                  Accepts Google Forms / ERP exports (Roll/USN, Branch including AIML/CIVIL/MCA, CGPA/%)
                </div>
              </div>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-[11px] font-medium dark:border-zinc-700 dark:bg-zinc-800">
              <UploadCloud className="h-3.5 w-3.5" /> Choose CSV
            </span>
            <input
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0] ?? null;
                setStudentsFile(f);
                if (f) void handlePreviewUploads(f, openingsFile);
              }}
            />
          </label>

          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-dashed border-zinc-300 bg-zinc-50/70 p-4 transition hover:border-zinc-400 dark:border-zinc-700 dark:bg-zinc-900/50">
            <div className="flex min-w-0 items-center gap-3">
              <div className="rounded-lg border border-zinc-200 bg-white p-2 text-zinc-700 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-200">
                <FileJson className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-zinc-950 dark:text-zinc-100">
                  {openingsFile ? openingsFile.name : "Upload openings_raw.json (optional)"}
                </div>
                <div className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                  Array of opening objects (supports inconsistent keys &amp; values)
                </div>
              </div>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1 rounded-md border border-zinc-200 bg-white px-2.5 py-1 text-[11px] font-medium dark:border-zinc-700 dark:bg-zinc-800">
              <UploadCloud className="h-3.5 w-3.5" /> Choose JSON
            </span>
            <input
              type="file"
              accept=".json,application/json"
              className="sr-only"
              onChange={(e) => {
                const f = e.target.files?.[0] ?? null;
                setOpeningsFile(f);
                if (f) void handlePreviewUploads(studentsFile, f);
              }}
            />
          </label>
        </div>

        <div className="mt-4 rounded-xl border border-zinc-200 bg-zinc-50/80 p-4 dark:border-zinc-800 dark:bg-zinc-900/60">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Globe2 className="h-4 w-4 text-zinc-600 dark:text-zinc-300" />
              <span className="text-xs font-semibold text-zinc-950 dark:text-zinc-50">
                Fetch Real Public Dataset Online (GitHub / CSV URL)
              </span>
            </div>
            <Badge tone="slate">Live HTTP Adapter</Badge>
          </div>
          <div className="mt-3 grid gap-2.5 md:grid-cols-12">
            <select
              value={selectedPreset}
              onChange={(e) => setSelectedPreset(e.target.value)}
              aria-label="Online dataset preset"
              className="rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-900 md:col-span-5"
            >
              {presets.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
            <input
              type="url"
              value={customStudentsUrl}
              onChange={(e) => setCustomStudentsUrl(e.target.value)}
              placeholder="Or paste raw CSV URL (optional, overrides preset)..."
              aria-label="Custom CSV URL"
              className="rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs focus:border-zinc-400 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 md:col-span-4"
            />
            <div className="flex gap-2 md:col-span-3">
              <button
                type="button"
                disabled={working}
                onClick={() => void handleLoadOnline(true)}
                className="flex-1 rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
              >
                Preview Online
              </button>
              <button
                type="button"
                disabled={working}
                onClick={() => void handleLoadOnline(false)}
                className="flex-1 rounded-lg bg-zinc-900 px-3 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
              >
                Fetch &amp; Load
              </button>
            </div>
          </div>
        </div>
      </Card>

      <Card className="grid divide-y divide-zinc-200 sm:grid-cols-2 sm:divide-y-0 sm:divide-x lg:grid-cols-4 dark:divide-zinc-800">
        <div className="p-4 sm:p-5">
          <div className="text-xs text-zinc-500">Raw Student Rows</div>
          <div className="mt-1.5 text-2xl font-semibold tabular-nums">{preview.stats.raw_students}</div>
          <div className="mt-1 text-xs text-zinc-500">{preview.stats.duplicates_removed} duplicates merged</div>
        </div>
        <div className="p-4 sm:p-5">
          <div className="text-xs text-zinc-500">Unique Clean Students</div>
          <div className="mt-1.5 text-2xl font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
            {preview.stats.unique_students}
          </div>
        </div>
        <div className="p-4 sm:p-5">
          <div className="text-xs text-zinc-500">Openings / Seats</div>
          <div className="mt-1.5 text-2xl font-semibold tabular-nums">
            {preview.stats.cleaned_openings} / {preview.stats.total_seats}
          </div>
        </div>
        <div className="p-4 sm:p-5">
          <div className="text-xs text-zinc-500">Total Repairs Logged</div>
          <div className="mt-1.5 text-2xl font-semibold tabular-nums">{preview.stats.repairs_count}</div>
          <div className="mt-1 text-xs text-zinc-500">{Object.keys(preview.issue_counts).length} distinct issue types</div>
        </div>
      </Card>

      <Card className="p-5">
        <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
          Data-Quality Repairs by Issue Type
        </h3>
        <p className="mb-3 text-xs text-zinc-500 dark:text-zinc-400">
          Every transformation recorded in <code className="font-mono">data_quality_log</code>
        </p>
        <div className="h-80 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={issueChartData} layout="vertical" margin={{ top: 4, right: 24, left: 10, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#a1a1aa" opacity={0.25} />
              <XAxis type="number" tick={{ fontSize: 11, fill: "#71717a" }} />
              <YAxis type="category" dataKey="issue" interval={0} width={225} tick={{ fontSize: 11, fill: "#71717a" }} />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#18181b",
                  borderColor: "#3f3f46",
                  borderRadius: "8px",
                  color: "#fafafa",
                  fontSize: "12px",
                }}
              />
              <Bar dataKey="count" fill="#0284c7" radius={[0, 4, 4, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <Card className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {(["students", "openings", "logs"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-medium transition ${
                  tab === t
                    ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                    : "border border-zinc-200 bg-white text-zinc-600 hover:text-zinc-950 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300"
                }`}
              >
                {t === "students"
                  ? `Students Raw vs Cleaned (${preview.students_preview.length})`
                  : t === "openings"
                    ? `Openings Raw vs Cleaned (${preview.openings_preview.length})`
                    : `Quality Audit Log (${overview.db_quality_total})`}
              </button>
            ))}
          </div>
          {tab === "students" && (
            <label className="flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-300">
              <input
                type="checkbox"
                checked={onlyRepaired}
                onChange={(e) => setOnlyRepaired(e.target.checked)}
                className="rounded border-zinc-400"
              />
              Show rows with repairs/duplicates only
            </label>
          )}
        </div>

        {tab === "students" && (
          <div className="max-h-[460px] overflow-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-zinc-50 text-[11px] font-medium text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400">
                <tr>
                  <th className="px-3 py-2.5">Row</th>
                  <th className="px-3 py-2.5">Messy Raw Input</th>
                  <th className="px-3 py-2.5">Cleaned Canonical Output</th>
                  <th className="px-3 py-2.5">Repairs Applied</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {studentRows.slice(0, 80).map((item) => (
                  <tr key={item.row_index} className="align-top">
                    <td className="px-3 py-2.5 font-mono text-zinc-500">#{item.row_index}</td>
                    <td className="max-w-xs px-3 py-2.5">
                      <div className="font-mono text-[11px] text-rose-700 dark:text-rose-300">
                        {item.raw["Roll No"]} · {item.raw["Dept"]} · CGPA: {item.raw["CGPA/Percent"] || "empty"} · BL: {item.raw["Backlogs"]}
                      </div>
                      <div className="mt-1 truncate text-[11px] text-zinc-500">{item.raw["Resume"]}</div>
                      <div className="mt-0.5 truncate text-[10px] text-zinc-400">
                        Prefs: {item.raw["Pref_Placement"]}
                      </div>
                    </td>
                    <td className="max-w-xs px-3 py-2.5">
                      {item.cleaned ? (
                        <div>
                          <div className="flex items-center gap-1.5 font-mono text-[11px] text-emerald-700 dark:text-emerald-300">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            {item.cleaned.roll_no} · {item.cleaned.branch} · CGPA: {item.cleaned.cgpa.toFixed(2)} · BL: {item.cleaned.backlogs}
                          </div>
                          <div className="mt-1 flex flex-wrap gap-1">
                            {item.cleaned.skills.map((s) => (
                              <Badge key={s} tone="slate" className="text-[10px] px-1.5 py-0">
                                {s}
                              </Badge>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <Badge tone="rose">
                          {item.status === "duplicate_dropped" ? "Duplicate Dropped (Kept Richer Row)" : "Rejected Invalid"}
                        </Badge>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="flex flex-wrap gap-1">
                        {item.repairs.slice(0, 5).map((rep, idx) => (
                          <Badge key={idx} tone="amber" className="text-[10px]">
                            {rep.issue}: {rep.raw} <ArrowRight className="h-2.5 w-2.5" /> {rep.cleaned}
                          </Badge>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === "openings" && (
          <div className="max-h-[460px] overflow-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-zinc-50 text-[11px] font-medium text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400">
                <tr>
                  <th className="px-3 py-2.5">#</th>
                  <th className="px-3 py-2.5">Messy Raw JSON</th>
                  <th className="px-3 py-2.5">Cleaned Opening Record</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {preview.openings_preview.map((item) => (
                  <tr key={item.index} className="align-top">
                    <td className="px-3 py-2.5 font-mono text-zinc-500">#{item.index}</td>
                    <td className="max-w-md px-3 py-2.5 font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                      <pre className="whitespace-pre-wrap break-all">{JSON.stringify(item.raw)}</pre>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="font-semibold text-emerald-700 dark:text-emerald-300">
                        {item.cleaned.org_name} ({item.cleaned.kind}) · cap={item.cleaned.capacity}, minCGPA={item.cleaned.min_cgpa}
                      </div>
                      <div className="mt-1 text-[11px] text-zinc-500">
                        Branches: {item.cleaned.branches.join(", ")}
                      </div>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {item.cleaned.skills.map((s) => (
                          <Badge key={s} tone="slate" className="text-[10px] px-1.5 py-0">
                            {s}
                          </Badge>
                        ))}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {tab === "logs" && (
          <div className="max-h-[460px] overflow-auto rounded-lg border border-zinc-200 dark:border-zinc-800">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-zinc-50 text-[11px] font-medium text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400">
                <tr>
                  <th className="px-3 py-2.5">ID</th>
                  <th className="px-3 py-2.5">Source</th>
                  <th className="px-3 py-2.5">Issue Type</th>
                  <th className="px-3 py-2.5">Before → After</th>
                  <th className="px-3 py-2.5">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {overview.db_quality_logs.map((row) => (
                  <tr key={row.log_id}>
                    <td className="px-3 py-2 font-mono text-zinc-500">{row.log_id}</td>
                    <td className="px-3 py-2 font-mono text-[11px]">{row.source}</td>
                    <td className="px-3 py-2">
                      <Badge tone="amber">{row.issue}</Badge>
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px]">
                      {row.raw_value || row.cleaned_value ? `${row.raw_value} -> ${row.cleaned_value}` : "—"}
                    </td>
                    <td className="px-3 py-2 text-zinc-500 dark:text-zinc-400">{row.detail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
