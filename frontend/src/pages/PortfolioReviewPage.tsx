import { useCallback, useEffect, useState } from "react";
import { CheckCircle2, FolderGit2, Globe, Sparkles, Trash2, XCircle } from "lucide-react";
import { api } from "../api/client";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../components/Toast";
import { Badge, Card, EmptyState, ErrorState } from "../components/UiPrimitives";

type ReviewRes = Awaited<ReturnType<typeof api.reviewGithubRepo>>;
type HistoryItem = Awaited<ReturnType<typeof api.listPortfolioReviews>>["reviews"][number];

export function PortfolioReviewPage() {
  const { profile, serverFlags } = useAuth();
  const { pushToast } = useToast();
  const [ghUrl, setGhUrl] = useState("");
  const [pfUrl, setPfUrl] = useState("");
  const [includeAi, setIncludeAi] = useState(false);
  const [result, setResult] = useState<ReviewRes | null>(null);
  const [history, setHistory] = useState<HistoryItem[]>([]);
  const [busy, setBusy] = useState<"" | "github" | "portfolio">("");
  const [error, setError] = useState<string | null>(null);

  const loadHistory = useCallback(async () => {
    try {
      const res = await api.listPortfolioReviews();
      setHistory(res.reviews);
    } catch {
      // Optional if migration 0005 isn't applied yet.
    }
  }, []);

  useEffect(() => {
    void loadHistory();
  }, [loadHistory]);

  const runGithub = async () => {
    setBusy("github");
    setError(null);
    setResult(null);
    try {
      const res = await api.reviewGithubRepo(ghUrl.trim(), includeAi);
      setResult(res);
      if (res.saved) void loadHistory();
    } catch (e) {
      setError(e instanceof Error ? e.message : "GitHub review failed.");
    } finally {
      setBusy("");
    }
  };

  const runPortfolio = async () => {
    setBusy("portfolio");
    setError(null);
    setResult(null);
    try {
      const res = await api.reviewPortfolioSite(pfUrl.trim(), includeAi);
      setResult(res);
      if (res.saved) void loadHistory();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Portfolio audit failed.");
    } finally {
      setBusy("");
    }
  };

  const inputCls =
    "flex-1 min-w-[220px] rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100";

  return (
    <div className="space-y-5">
      <div className="grid gap-4 md:grid-cols-2">
        <Card className="p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2">
            <FolderGit2 className="h-4 w-4 text-zinc-700 dark:text-zinc-300" />
            <h3 className="text-sm font-semibold">GitHub Repository Audit</h3>
          </div>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Checks languages, README depth, setup docs, tests, CI workflows, license, and 90-day commits.
          </p>
          <div className="flex flex-wrap gap-2">
            <input className={inputCls} placeholder="https://github.com/owner/repo" value={ghUrl} onChange={(e) => setGhUrl(e.target.value)} aria-label="GitHub repository URL" />
            {profile?.github_url && (
              <button type="button" onClick={() => setGhUrl(profile.github_url)} className="rounded-lg border border-zinc-300 px-2.5 py-1.5 text-[11px] hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">
                Use mine
              </button>
            )}
            <button
              type="button"
              disabled={busy !== "" || !ghUrl.trim()}
              onClick={() => void runGithub()}
              className="rounded-lg bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
            >
              {busy === "github" ? "Checking…" : "Audit repo"}
            </button>
          </div>
        </Card>

        <Card className="p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Globe className="h-4 w-4 text-zinc-700 dark:text-zinc-300" />
            <h3 className="text-sm font-semibold">Portfolio Website Audit</h3>
          </div>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Runs mobile Lighthouse (PageSpeed Insights) + SSRF-safe broken-link check on public HTTPS sites.
          </p>
          <div className="flex flex-wrap gap-2">
            <input className={inputCls} placeholder="https://yourportfolio.dev" value={pfUrl} onChange={(e) => setPfUrl(e.target.value)} aria-label="Portfolio website URL" />
            {profile?.portfolio_url && (
              <button type="button" onClick={() => setPfUrl(profile.portfolio_url)} className="rounded-lg border border-zinc-300 px-2.5 py-1.5 text-[11px] hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">
                Use mine
              </button>
            )}
            <button
              type="button"
              disabled={busy !== "" || !pfUrl.trim()}
              onClick={() => void runPortfolio()}
              className="rounded-lg bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
            >
              {busy === "portfolio" ? "Auditing…" : "Audit site"}
            </button>
          </div>
        </Card>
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
        Include optional AI critique (fetched text strictly treated as untrusted data)
      </label>

      {error && <ErrorState message={error} />}

      {result && (
        <Card className="p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-base font-semibold capitalize">
                {result.review_type} Audit — {result.score === null ? "Partial" : `${result.score}/100`}
              </h3>
              <p className="text-xs text-zinc-500 font-mono">{result.target_url}</p>
            </div>
            <Badge tone={result.score !== null && result.score >= 80 ? "emerald" : "amber"}>
              {result.review_type === "github" ? "GitHub REST" : "PageSpeed Insights"}
            </Badge>
          </div>

          <ul className="space-y-1.5 text-xs">
            {result.findings.map((f) => (
              <li key={f.label} className="flex items-start gap-2">
                {f.passed ? (
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" />
                ) : (
                  <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" />
                )}
                <span>
                  <span className="font-medium">{f.label}</span>
                  {!f.passed && <span className="text-zinc-500"> — {f.fix}</span>}
                </span>
              </li>
            ))}
          </ul>

          {result.review_type === "github" && Array.isArray(result.summary?.languages) && (
            <div className="flex flex-wrap gap-1.5 pt-2">
              {(result.summary.languages as { language: string; pct: number }[]).map((l) => (
                <Badge key={l.language} tone="slate">{l.language} {l.pct}%</Badge>
              ))}
            </div>
          )}

          {result.review_type === "portfolio" && Array.isArray(result.summary?.broken_links) && result.summary.broken_links.length > 0 && (
            <div className="rounded-lg border border-amber-200 bg-amber-50/70 p-3 text-xs dark:border-amber-900 dark:bg-amber-950/20">
              <p className="font-semibold mb-1">Broken / Blocked Links</p>
              {(result.summary.broken_links as { url: string; status: string | number; reason: string }[]).map((b) => (
                <p key={b.url} className="font-mono text-[11px]">{b.status}: {b.url} ({b.reason})</p>
              ))}
            </div>
          )}

          {result.ai_feedback && (
            <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-xs whitespace-pre-wrap dark:border-zinc-800 dark:bg-zinc-900/50">
              {result.ai_feedback}
            </div>
          )}
        </Card>
      )}

      {history.length === 0 ? (
        <EmptyState title="No saved audits yet" description="Run a GitHub repo or portfolio website check above to build your audit history." />
      ) : (
        <Card className="p-4 sm:p-5 space-y-2">
          <h3 className="text-sm font-semibold">Recent Audits</h3>
          <ul className="divide-y divide-zinc-100 text-xs dark:divide-zinc-800">
            {history.map((h) => (
              <li key={h.id} className="flex items-center justify-between gap-2 py-2">
                <div className="min-w-0">
                  <Badge tone="slate">{h.review_type}</Badge>
                  <span className="ml-2 font-mono truncate">{h.target_url}</span>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <span className="font-semibold tabular-nums">
                    {h.score === null ? "N/A" : `${h.score}/100`}
                  </span>
                  <button
                    type="button"
                    aria-label="Delete audit"
                    onClick={() =>
                      void api.deletePortfolioReview(h.id)
                        .then(loadHistory)
                        .catch((err) => pushToast("error", "Delete Failed", err instanceof Error ? err.message : "Could not delete audit."))
                    }
                    className="rounded border border-rose-200 p-1 text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-400"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
}
