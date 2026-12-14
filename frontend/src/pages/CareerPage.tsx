import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, ExternalLink, FileUp, Sparkles, TrendingUp, XCircle } from "lucide-react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api } from "../api/client";
import { useAuth } from "../contexts/AuthContext";
import { isSafeHttpsUrl } from "../lib/supabase";
import { Badge, Card, EmptyState, ErrorState, LoadingState } from "../components/UiPrimitives";
import { AuthPanel } from "./AuthPanel";

const HrConnect = lazy(() => import("./HrConnect").then((m) => ({ default: m.HrConnect })));
const JobsAndHrPage = lazy(() => import("./JobsAndHrPage").then((m) => ({ default: m.JobsAndHrPage })));
const PortfolioReviewPage = lazy(() => import("./PortfolioReviewPage").then((m) => ({ default: m.PortfolioReviewPage })));
const SkillRoadmapPage = lazy(() => import("./SkillRoadmapPage").then((m) => ({ default: m.SkillRoadmapPage })));
const StudentProfilePage = lazy(() => import("./StudentProfilePage").then((m) => ({ default: m.StudentProfilePage })));

type AnalyzeResult = Awaited<ReturnType<typeof api.analyzeResume>>;
type HistoryRow = Awaited<ReturnType<typeof api.getAtsHistory>>["history"][number];

const PART_LABELS: Record<string, string> = {
  format: "Format",
  keywords: "Keywords",
  impact: "Impact",
  role_match: "Role Match",
};

export function CareerPage() {
  const { session, profile, supabaseReady, serverFlags } = useAuth();
  const [tab, setTab] = useState<"ats" | "roadmap" | "portfolio" | "jobs" | "profile" | "hr">("ats");
  const [role, setRole] = useState("software developer");
  const [jd, setJd] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [includeAi, setIncludeAi] = useState(false);
  const [result, setResult] = useState<AnalyzeResult | null>(null);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    if (!session) {
      setHistory([]);
      return;
    }
    try {
      const res = await api.getAtsHistory();
      setHistory(res.history);
    } catch {
      // History stays empty if migration 0003 isn't applied yet.
    }
  }, [session]);

  useEffect(() => {
    if (session && tab === "ats") void loadHistory();
  }, [session, tab, loadHistory]);

  async function analyze() {
    if (!file) {
      setError("Choose a text-based PDF, DOCX, or .txt resume first.");
      return;
    }
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const data = await api.analyzeResume(role, file, includeAi, jd);
      setResult(data);
      if (data.saved_to_history) void loadHistory();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Analysis failed. Try again.");
    } finally {
      setBusy(false);
    }
  }

  const chartData = [...history]
    .reverse()
    .map((h, i) => ({
      run: `#${i + 1}`,
      date: new Date(h.created_at).toLocaleDateString(),
      total: h.total_score,
      format: h.format_score,
      keywords: h.keywords_score,
      impact: h.impact_score,
    }));

  return (
    <div className="space-y-5">
      <AuthPanel />

      {!supabaseReady || !session ? (
        <EmptyState
          title="Sign in to analyze resumes and connect with verified HR"
          description="Career Hub endpoints verify your Supabase JWT and apply per-user rate limits. Your uploaded resume is never stored on disk."
        />
      ) : (
        <>
          <div role="tablist" aria-label="Career Hub sections" className="inline-flex flex-wrap rounded-lg border border-zinc-200 bg-zinc-100/80 p-0.5 text-xs dark:border-zinc-800 dark:bg-zinc-900">
            {([
              ["ats", "Resume ATS"],
              ["roadmap", "Skill Gap & Roadmap"],
              ["portfolio", "Portfolio Audit"],
              ["jobs", "Jobs & HR"],
              ["profile", "Profile & Resumes"],
              ["hr", "HR Connect"],
            ] as const).map(([id, label]) => (
              <button
                key={id}
                role="tab"
                type="button"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={`rounded-md px-3 py-1.5 font-medium transition ${
                  tab === id
                    ? "bg-white text-zinc-950 shadow-2xs dark:bg-zinc-800 dark:text-white"
                    : "text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <Suspense fallback={<LoadingState label="Loading section…" />}>
          {tab === "profile" && <StudentProfilePage />}
          {tab === "roadmap" && <SkillRoadmapPage />}
          {tab === "portfolio" && <PortfolioReviewPage />}
          {tab === "jobs" && <JobsAndHrPage />}
          {tab === "hr" && <HrConnect />}
          </Suspense>
          {tab === "ats" && (
            <>
              <Card className="p-4 sm:p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                      Resume ATS Estimator & JD Compare
                    </h2>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      PDF, DOCX, or UTF-8 .txt (max 2 MB). Score is an estimate only, not what any employer&apos;s ATS will return.
                    </p>
                  </div>
                  <Badge tone="amber">Estimate only</Badge>
                </div>

                <div className="flex flex-wrap items-center gap-3">
                  <input
                    className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                    value={role}
                    maxLength={60}
                    onChange={(e) => setRole(e.target.value)}
                    placeholder="Target role"
                    aria-label="Target role"
                  />
                  <label className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-dashed border-zinc-300 bg-zinc-50 px-3 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-300 dark:hover:bg-zinc-800">
                    <FileUp className="h-4 w-4" />
                    <span>{file ? file.name : "Choose .pdf, .docx, or .txt"}</span>
                    <input
                      type="file"
                      className="sr-only"
                      accept=".pdf,.docx,.txt"
                      onChange={(e) => setFile(e.target.files?.[0] ?? null)}
                      aria-label="Resume file"
                    />
                  </label>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void analyze()}
                    className="rounded-lg bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-500 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
                  >
                    {busy ? "Analyzing…" : "Analyze resume"}
                  </button>
                </div>

                <label className="block space-y-1 text-xs">
                  <span className="text-zinc-600 dark:text-zinc-400">
                    Optional job description (paste to compare required skills & keywords directly)
                  </span>
                  <textarea
                    rows={3}
                    maxLength={10000}
                    value={jd}
                    onChange={(e) => setJd(e.target.value)}
                    placeholder="Paste a target job description here…"
                    className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs text-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                  />
                </label>

                <label className="inline-flex items-center gap-2 text-xs text-zinc-600 dark:text-zinc-400">
                  <input
                    type="checkbox"
                    checked={includeAi}
                    onChange={(e) => setIncludeAi(e.target.checked)}
                    disabled={!profile?.ai_consent || !serverFlags.ai_configured}
                    className="rounded border-zinc-300"
                  />
                  <Sparkles className="h-3.5 w-3.5" />
                  <span>
                    Include optional AI critique (PII redacted; never invents facts or numbers)
                    {!serverFlags.ai_configured
                      ? " — GEMINI_API_KEY not configured"
                      : !profile?.ai_consent
                      ? " — enable AI consent in Profile & Resumes"
                      : ""}
                  </span>
                </label>

                {error && <ErrorState message={error} />}
              </Card>

              {result && (
                <div className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                    <Card className="p-4">
                      <p className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">Overall Estimate</p>
                      <p className="mt-1 text-3xl font-bold tabular-nums text-zinc-950 dark:text-zinc-50">
                        {result.score}<span className="text-sm font-normal text-zinc-400">/100</span>
                      </p>
                      <p className="mt-1 text-[10px] text-zinc-500 dark:text-zinc-400">
                        {result.estimated_without_jd ? "No JD/jobs — reweighted" : `${result.jobs_analyzed} live postings`}
                      </p>
                    </Card>
                    {result.breakdown &&
                      Object.entries(result.breakdown).map(([key, part]) => (
                        <Card key={key} className="p-4 space-y-1">
                          <div className="flex items-center justify-between text-[11px]">
                            <span className="font-medium text-zinc-500 dark:text-zinc-400">
                              {PART_LABELS[key] || key}
                            </span>
                            <span className="font-mono text-[10px] text-zinc-400">
                              {Math.round(part.weight * 100)}%
                            </span>
                          </div>
                          <p className="text-2xl font-semibold tabular-nums text-zinc-950 dark:text-zinc-50">
                            {part.score === null ? "N/A" : part.score}
                          </p>
                          <ul className="space-y-0.5 text-[10px] text-zinc-500 dark:text-zinc-400">
                            {part.evidence.slice(0, 2).map((ev) => (
                              <li key={ev}>• {ev}</li>
                            ))}
                          </ul>
                        </Card>
                      ))}
                  </div>

                  <div className="grid gap-4 md:grid-cols-2">
                    <Card className="p-4 sm:p-5 space-y-2.5">
                      <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                        Format Checks & Evidence
                      </h3>
                      <ul className="space-y-1.5 text-xs">
                        {result.checks.map((c) => (
                          <li key={c.label} className="flex items-start gap-2">
                            {c.passed ? (
                              <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                            ) : (
                              <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                            )}
                            <span>
                              <span className="font-medium text-zinc-900 dark:text-zinc-100">{c.label}</span>
                              {c.evidence && <span className="text-zinc-400"> ({c.evidence})</span>}
                              {!c.passed && <span className="text-zinc-500 dark:text-zinc-400"> — {c.fix}</span>}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </Card>

                    <Card className="p-4 sm:p-5 space-y-3">
                      <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                        {result.jd_match ? "Job Description Comparison" : "Skills to Learn Next"}
                      </h3>
                      {result.jd_match ? (
                        <div className="space-y-2 text-xs">
                          <div>
                            <p className="font-medium text-emerald-700 dark:text-emerald-400">
                              Matched ({result.jd_match.matched_skills.length})
                            </p>
                            <p className="text-zinc-600 dark:text-zinc-400">
                              {result.jd_match.matched_skills.join(", ") || "None yet"}
                            </p>
                          </div>
                          <div>
                            <p className="font-medium text-amber-700 dark:text-amber-400">
                              Missing from JD ({result.jd_match.missing_skills.length})
                            </p>
                            <p className="text-zinc-600 dark:text-zinc-400">
                              {result.jd_match.missing_skills.join(", ") || "All listed JD skills matched"}
                            </p>
                          </div>
                        </div>
                      ) : result.gaps.length === 0 ? (
                        <p className="text-xs text-zinc-500 dark:text-zinc-400">
                          No missing top skills detected from the fetched sample.
                        </p>
                      ) : (
                        <ul className="space-y-1.5 text-xs">
                          {result.gaps.map((g) => (
                            <li key={g.skill} className="flex items-center justify-between gap-2">
                              <span className="font-medium text-zinc-800 dark:text-zinc-200">{g.skill}</span>
                              <span className="tabular-nums text-zinc-500 dark:text-zinc-400">
                                {g.percent}% of {g.sample_size ?? result.jobs_analyzed} postings
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                      <div className="border-t border-zinc-200 pt-2.5 text-xs text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                        Detected in your resume:{" "}
                        <span className="text-zinc-800 dark:text-zinc-200">{result.have.join(", ") || "none"}</span>
                      </div>
                    </Card>

                    {result.bullet_rewrites && result.bullet_rewrites.length > 0 && (
                      <Card className="p-4 sm:p-5 space-y-3 md:col-span-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                            Bullet Rewrite Suggestions (Zero Invented Facts)
                          </h3>
                          <Badge tone="slate">Deterministic templates</Badge>
                        </div>
                        <div className="space-y-2.5 text-xs">
                          {result.bullet_rewrites.map((rw, idx) => (
                            <div key={idx} className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 space-y-1 dark:border-zinc-800 dark:bg-zinc-900/50">
                              <p className="text-zinc-500 line-through">{rw.original}</p>
                              <p className="font-medium text-zinc-900 dark:text-zinc-100">{rw.rewrite}</p>
                              <p className="text-[11px] text-amber-700 dark:text-amber-400">{rw.issue} · {rw.note}</p>
                            </div>
                          ))}
                        </div>
                      </Card>
                    )}

                    <Card className="p-4 sm:p-5 space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">Closest Live Jobs</h3>
                        {isSafeHttpsUrl(result.attribution?.url) && (
                          <a href={result.attribution.url} target="_blank" rel="noreferrer" className="text-[11px] text-zinc-500 underline hover:text-zinc-800 dark:text-zinc-400">
                            Powered by {result.attribution.source}
                          </a>
                        )}
                      </div>
                      {result.jobs.length === 0 ? (
                        <p className="text-xs text-zinc-500 dark:text-zinc-400">No live job matches returned for this role.</p>
                      ) : (
                        <ul className="space-y-1.5 text-xs">
                          {result.jobs.map((j) => (
                            <li key={j.url}>
                              <a className="inline-flex items-center gap-1 underline hover:text-zinc-950 dark:hover:text-zinc-50" href={j.url} target="_blank" rel="noreferrer">
                                {j.title}, {j.company}
                                <ExternalLink className="h-3 w-3 shrink-0" />
                              </a>
                            </li>
                          ))}
                        </ul>
                      )}
                    </Card>

                    {result.review ? (
                      <Card className="p-4 sm:p-5 whitespace-pre-wrap text-xs leading-relaxed text-zinc-800 dark:text-zinc-200">
                        <h3 className="mb-2 text-sm font-semibold text-zinc-950 dark:text-zinc-50">Optional AI Critique</h3>
                        {result.review}
                      </Card>
                    ) : result.ai_note ? (
                      <Card className="flex items-start gap-2.5 p-4 text-xs text-zinc-600 dark:text-zinc-400">
                        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                        <span>{result.ai_note}</span>
                      </Card>
                    ) : null}
                  </div>
                </div>
              )}

              {chartData.length > 0 && (
                <Card className="p-4 sm:p-5 space-y-3">
                  <div className="flex items-center gap-2">
                    <TrendingUp className="h-4 w-4 text-zinc-700 dark:text-zinc-300" />
                    <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                      ATS Estimate Score History
                    </h3>
                  </div>
                  <div className="h-56 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={chartData}>
                        <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} />
                        <XAxis dataKey="run" fontSize={11} />
                        <YAxis domain={[0, 100]} fontSize={11} />
                        <Tooltip />
                        <Line type="monotone" dataKey="total" name="Total" stroke="#18181b" strokeWidth={2} dot />
                        <Line type="monotone" dataKey="format" name="Format" stroke="#059669" strokeWidth={1.5} dot={false} />
                        <Line type="monotone" dataKey="impact" name="Impact" stroke="#d97706" strokeWidth={1.5} dot={false} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </Card>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
