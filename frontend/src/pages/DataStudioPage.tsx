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
  FileJson,
  FileSpreadsheet,
  Globe2,
  Play,
  RotateCcw,
  Sparkles,
  UploadCloud,
} from "lucide-react";
import { api } from "../api/client";
import { useToast } from "../components/Toast";
import { Badge, Card, ErrorState, KpiCard, LoadingState } from "../components/UiPrimitives";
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
      pushToast("error", "Online dataset load failed", err instanceof Error ? err.message : "Fetch error");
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
      {/* Top Upload + Action Strip */}
      <Card className="p-5">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <Badge tone="indigo">Unstructured Data ETL Pipeline</Badge>
              {(studentsFile || openingsFile) && (
                <Badge tone="amber">Staged Upload Preview Active</Badge>
              )}
            </div>
            <h2 className="mt-2 text-base font-bold text-slate-900 dark:text-white">
              Messy Raw Files → 3NF Normalized Database
            </h2>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Repairs mixed CGPA/percentage formats, branch aliases, free-text resumes (boundary-safe regex),
              fuzzy company preferences (<code className="font-mono">difflib</code>), duplicates, and per-branch median imputation.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              disabled={working}
              onClick={handleResetSynthetic}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Reset Seeded Data
            </button>
            <button
              type="button"
              disabled={working}
              onClick={handleCleanAndLoad}
              className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white shadow-sm shadow-indigo-600/25 hover:bg-indigo-500 disabled:opacity-50"
            >
              <Play className="h-3.5 w-3.5" />
              {working ? "Cleaning & Running..." : "Clean & Load into DB"}
            </button>
          </div>
        </div>

        <div className="mt-5 grid gap-4 md:grid-cols-2">
          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 transition hover:border-indigo-500 dark:border-slate-700 dark:bg-slate-900/60">
            <div className="flex items-center gap-3 min-w-0">
              <div className="rounded-xl bg-indigo-500/10 p-2.5 text-indigo-500">
                <FileSpreadsheet className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {studentsFile ? studentsFile.name : "Upload students_raw.csv (optional)"}
                </div>
                <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                  Columns: Roll No, Student Name, Dept, CGPA/Percent, Backlogs, Resume, Pref_*
                </div>
              </div>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-slate-200 px-2.5 py-1 text-[11px] font-medium dark:bg-slate-800">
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

          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-dashed border-slate-300 bg-slate-50 p-4 transition hover:border-cyan-500 dark:border-slate-700 dark:bg-slate-900/60">
            <div className="flex items-center gap-3 min-w-0">
              <div className="rounded-xl bg-cyan-500/10 p-2.5 text-cyan-500">
                <FileJson className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {openingsFile ? openingsFile.name : "Upload openings_raw.json (optional)"}
                </div>
                <div className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                  Array of opening objects (supports inconsistent keys & values)
                </div>
              </div>
            </div>
            <span className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-slate-200 px-2.5 py-1 text-[11px] font-medium dark:bg-slate-800">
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

        {/* Live Online Dataset Importer (GitHub / Public URL) */}
        <div className="mt-4 rounded-2xl border border-cyan-500/25 bg-cyan-500/5 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Globe2 className="h-4 w-4 text-cyan-500" />
              <span className="text-xs font-bold text-slate-900 dark:text-white">
                Fetch Real Public Dataset Online (GitHub / CSV URL)
              </span>
            </div>
            <Badge tone="cyan">Live HTTP Adapter</Badge>
          </div>
          <div className="mt-3 grid gap-2.5 md:grid-cols-12">
            <select
              value={selectedPreset}
              onChange={(e) => setSelectedPreset(e.target.value)}
              aria-label="Online dataset preset"
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs dark:border-slate-700 dark:bg-slate-900 md:col-span-5"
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
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs focus:border-cyan-500 focus:outline-none dark:border-slate-700 dark:bg-slate-900 md:col-span-4"
            />
            <div className="flex gap-2 md:col-span-3">
              <button
                type="button"
                disabled={working}
                onClick={() => void handleLoadOnline(true)}
                className="flex-1 rounded-xl border border-cyan-500/40 bg-white px-3 py-2 text-xs font-semibold text-cyan-700 hover:bg-cyan-500/10 disabled:opacity-50 dark:bg-slate-900 dark:text-cyan-300"
              >
                Preview Online
              </button>
              <button
                type="button"
                disabled={working}
                onClick={() => void handleLoadOnline(false)}
                className="flex-1 rounded-xl bg-cyan-600 px-3 py-2 text-xs font-semibold text-white hover:bg-cyan-500 disabled:opacity-50"
              >
                Fetch & Load
              </button>
            </div>
          </div>
        </div>
      </Card>

      {/* ETL Stats */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard label="Raw Student Rows" value={preview.stats.raw_students} subtext={`${preview.stats.duplicates_removed} duplicates merged`} />
        <KpiCard label="Unique Clean Students" value={preview.stats.unique_students} accent="emerald" />
        <KpiCard label="Openings / Seats" value={`${preview.stats.cleaned_openings} / ${preview.stats.total_seats}`} accent="cyan" />
        <KpiCard label="Total Repairs Logged" value={preview.stats.repairs_count} subtext={`${Object.keys(preview.issue_counts).length} distinct issue types`} icon={<Sparkles className="h-5 w-5" />} accent="amber" />
      </div>

      {/* Data Quality Issue Chart */}
      <Card className="p-5">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">
          Data-Quality Repairs by Issue Type
        </h3>
        <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">
          Every transformation recorded in <code className="font-mono">data_quality_log</code>
        </p>
        <div className="h-80 w-full">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={issueChartData} layout="vertical" margin={{ top: 4, right: 24, left: 10, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke="#334155" opacity={0.25} />
              <XAxis type="number" tick={{ fontSize: 11, fill: "#94a3b8" }} />
              <YAxis type="category" dataKey="issue" interval={0} width={225} tick={{ fontSize: 11, fill: "#94a3b8" }} />
              <Tooltip
                contentStyle={{
                  backgroundColor: "#0f172a",
                  borderColor: "#334155",
                  borderRadius: "12px",
                  color: "#f8fafc",
                  fontSize: "12px",
                }}
              />
              <Bar dataKey="count" fill="#6366f1" radius={[0, 6, 6, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>

      {/* Side-by-side Preview Tabs */}
      <Card className="p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            {(["students", "openings", "logs"] as const).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => setTab(t)}
                className={`rounded-xl px-3.5 py-1.5 text-xs font-semibold transition ${
                  tab === t
                    ? "bg-indigo-600 text-white"
                    : "bg-slate-100 text-slate-600 hover:text-slate-900 dark:bg-slate-800 dark:text-slate-300"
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
            <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={onlyRepaired}
                onChange={(e) => setOnlyRepaired(e.target.checked)}
                className="rounded border-slate-400 text-indigo-600"
              />
              Show rows with repairs/duplicates only
            </label>
          )}
        </div>

        {tab === "students" && (
          <div className="max-h-[460px] overflow-auto rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-100 text-[11px] font-semibold uppercase text-slate-600 dark:bg-slate-900 dark:text-slate-400">
                <tr>
                  <th className="px-3 py-2.5">Row</th>
                  <th className="px-3 py-2.5">Messy Raw Input</th>
                  <th className="px-3 py-2.5">Cleaned Canonical Output</th>
                  <th className="px-3 py-2.5">Repairs Applied</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80">
                {studentRows.slice(0, 80).map((item) => (
                  <tr key={item.row_index} className="align-top">
                    <td className="px-3 py-2.5 font-mono text-slate-500">#{item.row_index}</td>
                    <td className="max-w-xs px-3 py-2.5">
                      <div className="font-mono text-[11px] text-rose-600 dark:text-rose-300">
                        {item.raw["Roll No"]} · {item.raw["Dept"]} · CGPA: {item.raw["CGPA/Percent"] || "empty"} · BL: {item.raw["Backlogs"]}
                      </div>
                      <div className="mt-1 truncate text-[11px] text-slate-500">{item.raw["Resume"]}</div>
                      <div className="mt-0.5 truncate text-[10px] text-slate-400">
                        Prefs: {item.raw["Pref_Placement"]}
                      </div>
                    </td>
                    <td className="max-w-xs px-3 py-2.5">
                      {item.cleaned ? (
                        <div>
                          <div className="flex items-center gap-1.5 font-mono text-[11px] text-emerald-600 dark:text-emerald-300">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            {item.cleaned.roll_no} · {item.cleaned.branch} · CGPA: {item.cleaned.cgpa.toFixed(2)} · BL: {item.cleaned.backlogs}
                          </div>
                          <div className="mt-1 flex flex-wrap gap-1">
                            {item.cleaned.skills.map((s) => (
                              <Badge key={s} tone="cyan" className="text-[10px] px-1.5 py-0">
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
          <div className="max-h-[460px] overflow-auto rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-100 text-[11px] font-semibold uppercase text-slate-600 dark:bg-slate-900 dark:text-slate-400">
                <tr>
                  <th className="px-3 py-2.5">#</th>
                  <th className="px-3 py-2.5">Messy Raw JSON</th>
                  <th className="px-3 py-2.5">Cleaned Opening Record</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80">
                {preview.openings_preview.map((item) => (
                  <tr key={item.index} className="align-top">
                    <td className="px-3 py-2.5 font-mono text-slate-500">#{item.index}</td>
                    <td className="max-w-md px-3 py-2.5 font-mono text-[11px] text-slate-500 dark:text-slate-400">
                      <pre className="whitespace-pre-wrap break-all">{JSON.stringify(item.raw)}</pre>
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="font-semibold text-emerald-600 dark:text-emerald-300">
                        {item.cleaned.org_name} ({item.cleaned.kind}) · cap={item.cleaned.capacity}, minCGPA={item.cleaned.min_cgpa}
                      </div>
                      <div className="mt-1 text-[11px] text-slate-500">
                        Branches: {item.cleaned.branches.join(", ")}
                      </div>
                      <div className="mt-1 flex flex-wrap gap-1">
                        {item.cleaned.skills.map((s) => (
                          <Badge key={s} tone="indigo" className="text-[10px] px-1.5 py-0">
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
          <div className="max-h-[460px] overflow-auto rounded-xl border border-slate-200 dark:border-slate-800">
            <table className="w-full text-left text-xs">
              <thead className="sticky top-0 bg-slate-100 text-[11px] font-semibold uppercase text-slate-600 dark:bg-slate-900 dark:text-slate-400">
                <tr>
                  <th className="px-3 py-2.5">ID</th>
                  <th className="px-3 py-2.5">Source</th>
                  <th className="px-3 py-2.5">Issue Type</th>
                  <th className="px-3 py-2.5">Before → After</th>
                  <th className="px-3 py-2.5">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800/80">
                {overview.db_quality_logs.map((row) => (
                  <tr key={row.log_id}>
                    <td className="px-3 py-2 font-mono text-slate-500">{row.log_id}</td>
                    <td className="px-3 py-2 font-mono text-[11px]">{row.source}</td>
                    <td className="px-3 py-2">
                      <Badge tone="amber">{row.issue}</Badge>
                    </td>
                    <td className="px-3 py-2 font-mono text-[11px]">
                      {row.raw_value || row.cleaned_value ? `${row.raw_value} -> ${row.cleaned_value}` : "—"}
                    </td>
                    <td className="px-3 py-2 text-slate-500 dark:text-slate-400">{row.detail}</td>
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
