import { useCallback, useEffect, useState, Suspense, lazy } from "react";
import { AlertTriangle, CheckCircle2, Copy, ExternalLink, FileUp, Linkedin, Sparkles, Target, TrendingUp, XCircle } from "lucide-react";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api } from "../api/client";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../components/Toast";
import { isSafeHttpsUrl } from "../lib/supabase";
import { Badge, Card, EmptyState, ErrorState, LoadingState } from "../components/UiPrimitives";
import { AuthPanel } from "./AuthPanel";

const AdaptiveInterviewPage = lazy(() => import("./AdaptiveInterviewPage").then((m) => ({ default: m.AdaptiveInterviewPage })));
const AssessmentsPage = lazy(() => import("./AssessmentsPage").then((m) => ({ default: m.AssessmentsPage })));
const HrConnect = lazy(() => import("./HrConnect").then((m) => ({ default: m.HrConnect })));
const InterviewRepoPage = lazy(() => import("./InterviewRepoPage").then((m) => ({ default: m.InterviewRepoPage })));
const JobsAndHrPage = lazy(() => import("./JobsAndHrPage").then((m) => ({ default: m.JobsAndHrPage })));
const PortfolioReviewPage = lazy(() => import("./PortfolioReviewPage").then((m) => ({ default: m.PortfolioReviewPage })));
const SkillRoadmapPage = lazy(() => import("./SkillRoadmapPage").then((m) => ({ default: m.SkillRoadmapPage })));
const StudentProfilePage = lazy(() => import("./StudentProfilePage").then((m) => ({ default: m.StudentProfilePage })));

type AnalyzeResult = Awaited<ReturnType<typeof api.analyzeResume>>;
type HistoryRow = Awaited<ReturnType<typeof api.getAtsHistory>>["history"][number];
type SavedResume = Awaited<ReturnType<typeof api.getFullProfile>>["resumes"][number];
type PublicJobsData = Awaited<ReturnType<typeof api.getPublicRemoteJobs>>;

const CAREER_TABS = [
  ["ats", "Resume ATS"],
  ["roadmap", "Skill Gap & Roadmap"],
  ["portfolio", "Portfolio Audit"],
  ["interview-bank", "Interview Bank & RAG"],
  ["ai-interview", "AI Interviewer"],
  ["jobs", "Jobs & HR"],
  ["assessments", "Assessments"],
  ["profile", "Profile & Resumes"],
  ["hr", "HR Connect"],
] as const;

type CareerTabId = (typeof CAREER_TABS)[number][0];

const PART_LABELS: Record<string, string> = {
  format: "Format",
  keywords: "Keywords",
  impact: "Impact",
  role_match: "Role Match",
};

export function CareerPage({
  controlledTab,
  onTabChange,
  allowedTabs,
}: {
  controlledTab?: CareerTabId;
  onTabChange?: (tab: CareerTabId) => void;
  allowedTabs?: readonly CareerTabId[];
} = {}) {
  const { session, profile, supabaseReady, serverFlags } = useAuth();
  const { pushToast } = useToast();
  const visibleTabs = allowedTabs && allowedTabs.length > 0
    ? CAREER_TABS.filter(([id]) => allowedTabs.includes(id))
    : CAREER_TABS;
  const [internalTab, setInternalTab] = useState<CareerTabId>(visibleTabs[0]?.[0] ?? "ats");
  const rawTab = controlledTab ?? internalTab;
  const tab: CareerTabId = visibleTabs.some(([id]) => id === rawTab)
    ? rawTab
    : (visibleTabs[0]?.[0] ?? "ats");
  const setTab = (next: CareerTabId) => {
    setInternalTab(next);
    onTabChange?.(next);
  };
  const [role, setRole] = useState("software developer");
  const [jd, setJd] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [savedResumes, setSavedResumes] = useState<SavedResume[]>([]);
  const [selectedResumeId, setSelectedResumeId] = useState("");
  const [includeAi, setIncludeAi] = useState(false);
  const [syncingSkills, setSyncingSkills] = useState(false);
  const [result, setResult] = useState<AnalyzeResult | null>(null);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [publicJobs, setPublicJobs] = useState<PublicJobsData | null>(null);
  const [publicJobsError, setPublicJobsError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [liUrl, setLiUrl] = useState("");
  const [liText, setLiText] = useState("");
  const [liPdf, setLiPdf] = useState<File | null>(null);
  const [liBusy, setLiBusy] = useState(false);
  const [liResult, setLiResult] = useState<Awaited<ReturnType<typeof api.auditLinkedinProfile>> | null>(null);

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

  const loadSavedResumes = useCallback(async () => {
    if (!session) {
      setSavedResumes([]);
      return;
    }
    try {
      const res = await api.getFullProfile();
      setSavedResumes(res.resumes);
    } catch {
      setSavedResumes([]);
    }
  }, [session]);

  useEffect(() => {
    if (session && tab === "ats") {
      void loadHistory();
      void loadSavedResumes();
    }
  }, [session, tab, loadHistory, loadSavedResumes]);

  useEffect(() => {
    if (session) return;
    let active = true;
    api.getPublicRemoteJobs("software developer")
      .then((data) => {
        if (active) {
          setPublicJobs(data);
          setPublicJobsError(false);
        }
      })
      .catch(() => {
        if (active) setPublicJobsError(true);
      });
    return () => {
      active = false;
    };
  }, [session]);

  async function analyze() {
    if (!file && !selectedResumeId) {
      setError("Choose a text-based PDF, DOCX, or .txt resume — or select a saved resume version.");
      return;
    }
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const data = await api.analyzeResume(role, file, includeAi, jd, file ? "" : selectedResumeId);
      setResult(data);
      if (data.saved_to_history) void loadHistory();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Analysis failed. Try again.");
    } finally {
      setBusy(false);
    }
  }

  async function runLinkedinAudit() {
    if (!liPdf && liText.trim().length < 40) {
      pushToast("error", "Add LinkedIn Export", "Upload your LinkedIn 'Save to PDF' export or paste at least 40 chars of profile text.");
      return;
    }
    setLiBusy(true);
    try {
      const res = await api.auditLinkedinProfile({
        role,
        linkedinUrl: liUrl,
        profileText: liPdf ? "" : liText,
        profilePdf: liPdf,
      });
      setLiResult(res);
      pushToast("success", "LinkedIn Audited", `Estimated profile strength: ${res.score}/100 (zero scraping).`);
    } catch (e) {
      pushToast("error", "Audit Failed", e instanceof Error ? e.message : "Could not audit LinkedIn export.");
    } finally {
      setLiBusy(false);
    }
  }

  async function syncDetectedSkills() {
    if (!result?.have.length) return;
    setSyncingSkills(true);
    try {
      const res = await api.addSkillsBulk(result.have, "resume");
      pushToast("success", "Skills Synced", `Saved ${res.added} resume skills to your profile.`);
    } catch (e) {
      pushToast("error", "Sync Failed", e instanceof Error ? e.message : "Could not sync skills.");
    } finally {
      setSyncingSkills(false);
    }
  }

  function handleTabKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault();
    const idx = visibleTabs.findIndex(([id]) => id === tab);
    const delta = e.key === "ArrowRight" ? 1 : -1;
    const nextIdx = (idx + delta + visibleTabs.length) % visibleTabs.length;
    const nextId = visibleTabs[nextIdx][0];
    setTab(nextId);
    const nextBtn = e.currentTarget.querySelector<HTMLButtonElement>(`[data-tab-id="${nextId}"]`);
    nextBtn?.focus();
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
        <div className="space-y-4">
          <EmptyState
            title="Sign in to analyze resumes and connect with verified HR"
            description="Career Hub endpoints verify your Supabase JWT and apply per-user rate limits. Your uploaded resume is never stored on disk."
          />
          {!publicJobsError && publicJobs && publicJobs.jobs.length > 0 && (
            <Card className="p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                    Public Live Remote Jobs Preview
                  </h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    {publicJobs.attribution.text}
                  </p>
                </div>
                {isSafeHttpsUrl(publicJobs.attribution.url) && (
                  <a
                    href={publicJobs.attribution.url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-[11px] font-medium text-zinc-600 underline hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100"
                  >
                    Powered by {publicJobs.attribution.name}
                    <ExternalLink className="h-3 w-3" />
                  </a>
                )}
              </div>
              <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 text-xs">
                {publicJobs.jobs.filter((j) => isSafeHttpsUrl(j.url)).map((j) => (
                  <li key={j.url} className="rounded-lg border border-zinc-200 p-3 space-y-1 dark:border-zinc-800">
                    <a
                      href={j.url}
                      target="_blank"
                      rel="noreferrer"
                      className="flex items-start justify-between gap-2 font-medium text-zinc-900 hover:underline dark:text-zinc-100"
                    >
                      <span>{j.title}</span>
                      <ExternalLink className="mt-0.5 h-3 w-3 shrink-0 text-zinc-400" />
                    </a>
                    <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                      {j.company}{j.location ? ` · ${j.location}` : ""}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      {j.source && <Badge tone="slate">{j.source}</Badge>}
                      {j.salary && <Badge tone="emerald">{j.salary}</Badge>}
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      ) : (
        <>
          <div
            role="tablist"
            aria-label="Career Hub sections"
            onKeyDown={handleTabKeyDown}
            className="inline-flex flex-wrap rounded-lg border border-zinc-200 bg-zinc-100/80 p-0.5 text-xs dark:border-zinc-800 dark:bg-zinc-900"
          >
            {visibleTabs.map(([id, label]) => (
              <button
                key={id}
                data-tab-id={id}
                role="tab"
                type="button"
                aria-selected={tab === id}
                tabIndex={tab === id ? 0 : -1}
                onClick={() => setTab(id)}
                className={`rounded-md px-3 py-1.5 font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-500 ${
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
          {tab === "interview-bank" && <InterviewRepoPage />}
          {tab === "ai-interview" && <AdaptiveInterviewPage />}
          {tab === "jobs" && <JobsAndHrPage />}
          {tab === "assessments" && <AssessmentsPage />}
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
                      onChange={(e) => {
                        const f = e.target.files?.[0] ?? null;
                        setFile(f);
                        if (f) setSelectedResumeId("");
                      }}
                      aria-label="Resume file"
                    />
                  </label>
                  {savedResumes.length > 0 && (
                    <select
                      aria-label="Or analyze a saved resume"
                      value={selectedResumeId}
                      onChange={(e) => {
                        setSelectedResumeId(e.target.value);
                        if (e.target.value) setFile(null);
                      }}
                      className="rounded-lg border border-zinc-300 bg-white px-2.5 py-2 text-xs text-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                    >
                      <option value="">Or pick saved resume…</option>
                      {savedResumes.map((r) => (
                        <option key={r.id} value={r.id}>
                          v{r.version}: {r.file_name}{r.is_active ? " (active)" : ""}
                        </option>
                      ))}
                    </select>
                  )}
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
                      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-zinc-200 pt-2.5 text-xs text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                        <span>
                          Detected in your resume:{" "}
                          <span className="text-zinc-800 dark:text-zinc-200">{result.have.join(", ") || "none"}</span>
                        </span>
                        {result.have.length > 0 && (
                          <button
                            type="button"
                            disabled={syncingSkills}
                            onClick={() => void syncDetectedSkills()}
                            className="shrink-0 rounded-md border border-zinc-300 px-2.5 py-1 text-[11px] font-medium text-zinc-800 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                          >
                            {syncingSkills ? "Syncing…" : "Sync skills to Profile"}
                          </button>
                        )}
                      </div>
                    </Card>

                    {result.improvement_plan && result.improvement_plan.items.length > 0 && (
                      <Card className="p-4 sm:p-5 space-y-3 md:col-span-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="space-y-0.5">
                            <h3 className="flex items-center gap-1.5 text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                              <Target className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
                              ATS Score Improvement Areas &amp; Action Plan
                            </h3>
                            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                              Current: <strong>{result.improvement_plan.current_score}/100</strong> → Projected if fixed:{" "}
                              <strong className="text-emerald-700 dark:text-emerald-400">~{result.improvement_plan.projected_score}/100</strong>{" "}
                              (+{result.improvement_plan.potential_gain} pts potential, grounded in scorer weights).
                            </p>
                          </div>
                          <div className="flex items-center gap-2">
                            <Badge tone="rose">{result.improvement_plan.high_count} high</Badge>
                            <Badge tone="amber">{result.improvement_plan.medium_count} medium</Badge>
                            <button
                              type="button"
                              onClick={() => {
                                const text = result.improvement_plan!.items
                                  .map((it, i) => `${i + 1}. [${it.priority.toUpperCase()}] (+${it.estimated_gain} pts) ${it.title}\n   Evidence: ${it.evidence}\n   Fix: ${it.action}${it.template ? `\n   Template: ${it.template}` : ""}`)
                                  .join("\n\n");
                                void navigator.clipboard.writeText(text)
                                  .then(() => pushToast("success", "Checklist Copied", "ATS improvement checklist copied to clipboard."))
                                  .catch(() => pushToast("error", "Copy Failed", "Could not copy checklist."));
                              }}
                              className="inline-flex items-center gap-1 rounded-md border border-zinc-300 px-2.5 py-1 text-[11px] font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                            >
                              <Copy className="h-3 w-3" /> Copy plan
                            </button>
                          </div>
                        </div>
                        <div className="grid gap-2.5 md:grid-cols-2 text-xs">
                          {result.improvement_plan.items.map((it) => (
                            <div key={it.id} className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 space-y-1.5 dark:border-zinc-800 dark:bg-zinc-900/50">
                              <div className="flex flex-wrap items-center justify-between gap-1.5">
                                <span className="font-semibold text-zinc-900 dark:text-zinc-100">{it.title}</span>
                                <div className="flex items-center gap-1">
                                  <Badge tone={it.priority === "high" ? "rose" : "amber"}>{it.priority}</Badge>
                                  <Badge tone="emerald">+{it.estimated_gain} pts</Badge>
                                </div>
                              </div>
                              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">Evidence: {it.evidence}</p>
                              <p className="text-[11px] text-zinc-700 dark:text-zinc-300">{it.action}</p>
                              {it.template && (
                                <div className="flex items-start justify-between gap-2 rounded border border-zinc-200 bg-white px-2 py-1.5 font-mono text-[10px] dark:border-zinc-800 dark:bg-zinc-950">
                                  <span className="whitespace-pre-wrap">{it.template}</span>
                                  <button
                                    type="button"
                                    aria-label={`Copy template for ${it.title}`}
                                    onClick={() => void navigator.clipboard.writeText(it.template).then(() => pushToast("success", "Copied", "Template copied."))}
                                    className="shrink-0 text-zinc-400 hover:text-zinc-800 dark:hover:text-zinc-200"
                                  >
                                    <Copy className="h-3 w-3" />
                                  </button>
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      </Card>
                    )}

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
                        <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">Closest Live Market Jobs</h3>
                        {isSafeHttpsUrl(result.attribution?.url) && (
                          <a href={result.attribution.url} target="_blank" rel="noreferrer" className="text-[11px] text-zinc-500 underline hover:text-zinc-800 dark:text-zinc-400">
                            {result.attribution.source}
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

              <Card className="p-4 sm:p-5 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="flex items-center gap-1.5 text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                      <Linkedin className="h-4 w-4 text-sky-600 dark:text-sky-400" />
                      LinkedIn Profile Export Audit (Zero Scraping)
                    </h3>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">
                      On LinkedIn click <strong>More → Save to PDF</strong> and upload it here (or paste your About/Experience/Skills) to check keyword overlap and improvement areas.
                    </p>
                  </div>
                  <Badge tone="slate">Official PDF export only</Badge>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <input
                    className="min-w-[240px] flex-1 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                    placeholder="https://www.linkedin.com/in/your-name (optional URL check)"
                    value={liUrl}
                    onChange={(e) => setLiUrl(e.target.value)}
                    aria-label="LinkedIn profile URL"
                  />
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-dashed border-zinc-300 bg-zinc-50 px-3 py-1.5 text-xs font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:bg-zinc-800">
                    <FileUp className="h-3.5 w-3.5" />
                    <span>{liPdf ? liPdf.name : "Upload LinkedIn PDF"}</span>
                    <input type="file" accept=".pdf,.txt" className="sr-only" onChange={(e) => setLiPdf(e.target.files?.[0] ?? null)} />
                  </label>
                  <button
                    type="button"
                    disabled={liBusy}
                    onClick={() => void runLinkedinAudit()}
                    className="rounded-lg bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
                  >
                    {liBusy ? "Auditing…" : "Audit LinkedIn"}
                  </button>
                </div>
                <textarea
                  rows={2}
                  maxLength={12000}
                  value={liText}
                  onChange={(e) => setLiText(e.target.value)}
                  placeholder="…or paste your LinkedIn About, Experience, and Skills text here"
                  className="w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                />
                {liResult && (
                  <div className="space-y-2.5 rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-xs dark:border-zinc-800 dark:bg-zinc-900/50">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                        LinkedIn Strength Estimate: {liResult.score}/100
                      </span>
                      <span className="text-[10px] text-zinc-500">{liResult.disclaimer}</span>
                    </div>
                    <p className="text-[11px] text-zinc-600 dark:text-zinc-400">
                      Skills found ({liResult.skills_found.length}): {liResult.skills_found.join(", ") || "none"}
                      {liResult.missing_keywords.length > 0 && ` · Missing for '${role}': ${liResult.missing_keywords.join(", ")}`}
                    </p>
                    {liResult.improvement_areas.length > 0 && (
                      <ul className="space-y-1 text-[11px]">
                        {liResult.improvement_areas.map((imp) => (
                          <li key={imp.title} className="flex items-start gap-1.5">
                            <Badge tone={imp.priority === "high" ? "rose" : "amber"}>{imp.priority}</Badge>
                            <span><strong>{imp.title}:</strong> {imp.action}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                )}
              </Card>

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
