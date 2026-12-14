import { useState } from "react";
import { AlertTriangle, CheckCircle2, ExternalLink, FileUp, Sparkles, XCircle } from "lucide-react";
import { api } from "../api/client";
import { useAuth } from "../contexts/AuthContext";
import { isSafeHttpsUrl } from "../lib/supabase";
import { Badge, Card, EmptyState, ErrorState } from "../components/UiPrimitives";
import { AuthPanel } from "./AuthPanel";
import { HrConnect } from "./HrConnect";
import { StudentProfilePage } from "./StudentProfilePage";

type AnalyzeResult = {
  score: number;
  is_estimate: boolean;
  jobs_analyzed: number;
  attribution: { source: string; url: string };
  checks: { label: string; passed: boolean; fix: string }[];
  have: string[];
  gaps: { skill: string; percent: number }[];
  jobs: { title: string; company: string; url: string }[];
  review: string | null;
  ai_note: string | null;
};

export function CareerPage() {
  const { session, profile, supabaseReady, serverFlags } = useAuth();
  const [tab, setTab] = useState<"ats" | "profile" | "hr">("ats");
  const [role, setRole] = useState("software developer");
  const [file, setFile] = useState<File | null>(null);
  const [includeAi, setIncludeAi] = useState(false);
  const [result, setResult] = useState<AnalyzeResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function analyze() {
    if (!file) {
      setError("Choose a text-based PDF or .txt resume first.");
      return;
    }
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const data = await api.analyzeResume(role, file, includeAi);
      setResult(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Analysis failed. Try again.");
    } finally {
      setBusy(false);
    }
  }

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

          {tab === "profile" && <StudentProfilePage />}
          {tab === "hr" && <HrConnect />}
          {tab === "ats" && (
          <>
          <Card className="p-4 sm:p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                  Resume Check & Skill Gaps
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  PDF or UTF-8 .txt (max 2 MB). Analyzed in memory and never stored here.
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
                <span>{file ? file.name : "Choose .pdf or .txt"}</span>
                <input
                  type="file"
                  className="sr-only"
                  accept=".pdf,.txt"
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
                Include optional AI critique (PII redacted before sending)
                {!serverFlags.ai_configured
                  ? " — GEMINI_API_KEY not configured"
                  : !profile?.ai_consent
                  ? " — requires AI consent in profile (Phase 2)"
                  : ""}
              </span>
            </label>

            {error && <ErrorState message={error} />}
          </Card>

          {result && (
            <div className="grid gap-4 md:grid-cols-2">
              <Card className="p-4 sm:p-5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-base font-semibold text-zinc-950 dark:text-zinc-50">
                    Readiness estimate: {result.score}/100
                  </h3>
                  <Badge tone="slate">{result.jobs_analyzed} postings</Badge>
                </div>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Estimate only — not what any specific employer&apos;s ATS will return.{" "}
                  {result.jobs_analyzed === 0 && "No live postings matched, so format checks only."}
                </p>
                <ul className="space-y-1.5 pt-1 text-xs">
                  {result.checks.map((c) => (
                    <li key={c.label} className="flex items-start gap-2">
                      {c.passed ? (
                        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      ) : (
                        <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600 dark:text-amber-400" />
                      )}
                      <span>
                        <span className="font-medium text-zinc-900 dark:text-zinc-100">{c.label}</span>
                        {!c.passed && (
                          <span className="text-zinc-500 dark:text-zinc-400"> — {c.fix}</span>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              </Card>

              <Card className="p-4 sm:p-5 space-y-3">
                <h3 className="text-base font-semibold text-zinc-950 dark:text-zinc-50">
                  Skills to learn next
                </h3>
                {result.gaps.length === 0 ? (
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    No missing top skills detected from the fetched sample.
                  </p>
                ) : (
                  <ul className="space-y-1.5 text-xs">
                    {result.gaps.map((g) => (
                      <li key={g.skill} className="flex items-center justify-between gap-2">
                        <span className="font-medium text-zinc-800 dark:text-zinc-200">{g.skill}</span>
                        <span className="tabular-nums text-zinc-500 dark:text-zinc-400">
                          {g.percent}% of postings
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
                <div className="border-t border-zinc-200 pt-2.5 text-xs text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                  Detected in your resume:{" "}
                  <span className="text-zinc-800 dark:text-zinc-200">
                    {result.have.join(", ") || "none"}
                  </span>
                </div>
              </Card>

              <Card className="p-4 sm:p-5 space-y-2.5">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-base font-semibold text-zinc-950 dark:text-zinc-50">
                    Closest live jobs
                  </h3>
                  {isSafeHttpsUrl(result.attribution?.url) && (
                    <a
                      href={result.attribution.url}
                      target="_blank"
                      rel="noreferrer"
                      className="text-[11px] text-zinc-500 underline hover:text-zinc-800 dark:text-zinc-400 dark:hover:text-zinc-200"
                    >
                      Source: {result.attribution.source}
                    </a>
                  )}
                </div>
                {result.jobs.length === 0 ? (
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    No live job matches returned for this role.
                  </p>
                ) : (
                  <ul className="space-y-1.5 text-xs">
                    {result.jobs.map((j) => (
                      <li key={j.url}>
                        <a
                          className="inline-flex items-center gap-1 underline hover:text-zinc-950 dark:hover:text-zinc-50"
                          href={j.url}
                          target="_blank"
                          rel="noreferrer"
                        >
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
                  <h3 className="mb-2 text-base font-semibold text-zinc-950 dark:text-zinc-50">
                    Optional AI Critique
                  </h3>
                  {result.review}
                </Card>
              ) : result.ai_note ? (
                <Card className="flex items-start gap-2.5 p-4 text-xs text-zinc-600 dark:text-zinc-400">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
                  <span>{result.ai_note}</span>
                </Card>
              ) : null}
            </div>
          )}
          </>
          )}
        </>
      )}
    </div>
  );
}
