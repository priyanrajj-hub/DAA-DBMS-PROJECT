import { useCallback, useEffect, useState } from "react";
import { BarChart3, CheckSquare, ExternalLink, Map, Sparkles, Square, Trash2 } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api } from "../api/client";
import { useToast } from "../components/Toast";
import { isSafeHttpsUrl } from "../lib/supabase";
import { Badge, Card, EmptyState, ErrorState, LoadingState } from "../components/UiPrimitives";

type GapResponse = Awaited<ReturnType<typeof api.getSkillGaps>>;
type RoadmapRow = Awaited<ReturnType<typeof api.listRoadmaps>>["roadmaps"][number];

export function SkillRoadmapPage() {
  const { pushToast } = useToast();
  const [role, setRole] = useState("software developer");
  const [weeks, setWeeks] = useState(6);
  const [gaps, setGaps] = useState<GapResponse | null>(null);
  const [roadmaps, setRoadmaps] = useState<RoadmapRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadRoadmaps = useCallback(async () => {
    try {
      const res = await api.listRoadmaps();
      setRoadmaps(res.roadmaps);
    } catch {
      // Optional if migration 0004 not applied yet.
    }
  }, []);

  useEffect(() => {
    void loadRoadmaps();
  }, [loadRoadmaps]);

  const analyzeGaps = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.getSkillGaps(role);
      setGaps(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to analyze skill gaps.");
    } finally {
      setLoading(false);
    }
  };

  const generatePlan = async () => {
    setSaving(true);
    try {
      await api.createRoadmap(role, weeks);
      pushToast("success", "Roadmap Saved", `Created a ${weeks}-week free learning plan for ${role}.`);
      await loadRoadmaps();
    } catch (err) {
      pushToast("error", "Save Failed", err instanceof Error ? err.message : "Could not save roadmap.");
    } finally {
      setSaving(false);
    }
  };

  const updateTask = async (taskId: string, status: "todo" | "in_progress" | "done") => {
    try {
      await api.updateRoadmapTask(taskId, status);
      await loadRoadmaps();
    } catch (err) {
      pushToast("error", "Update Failed", err instanceof Error ? err.message : "Could not update task.");
    }
  };

  return (
    <div className="space-y-5">
      <Card className="p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
              Skill Gap Analyzer & Free Weekly Roadmap
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Uses Jobicy, Arbeitnow &amp; Remotive live postings (cached 6h), O*NET subset (CC BY 4.0), ESCO taxonomy, and optional Adzuna India API. No scraping.
            </p>
          </div>
          <Badge tone="slate">Verified Free Links</Badge>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <input
            value={role}
            onChange={(e) => setRole(e.target.value)}
            maxLength={80}
            aria-label="Target role for skill gap"
            className="rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
          />
          <select
            value={weeks}
            onChange={(e) => setWeeks(Number(e.target.value))}
            aria-label="Roadmap duration in weeks"
            className="rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
          >
            {[4, 6, 8, 12].map((w) => (
              <option key={w} value={w}>{w} weeks</option>
            ))}
          </select>
          <button
            type="button"
            disabled={loading}
            onClick={() => void analyzeGaps()}
            className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
          >
            <BarChart3 className="h-3.5 w-3.5" />
            {loading ? "Analyzing…" : "Analyze gaps"}
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void generatePlan()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 bg-white px-3.5 py-1.5 text-xs font-medium text-zinc-800 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {saving ? "Generating…" : "Save weekly roadmap"}
          </button>
        </div>
        {error && <ErrorState message={error} onRetry={() => void analyzeGaps()} />}
      </Card>

      {loading && <LoadingState label="Querying cached job demand & ESCO taxonomy…" />}

      {gaps && !loading && (
        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h4 className="text-sm font-semibold">Ranked Skill Gaps</h4>
              <Badge tone="amber">Sample: {gaps.sample_size} jobs</Badge>
            </div>
            {gaps.gaps.length === 0 ? (
              <EmptyState title="No skill gaps detected!" description="Your profile covers the core skills for this role." />
            ) : (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={gaps.gaps.slice(0, 8)} layout="vertical" margin={{ left: 20 }}>
                    <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} />
                    <XAxis type="number" domain={[0, 100]} unit="%" fontSize={11} />
                    <YAxis type="category" dataKey="skill" width={100} fontSize={11} />
                    <Tooltip formatter={(v: number) => [`${v}% of ${gaps.sample_size} postings`, "Demand"]} />
                    <Bar dataKey="demand_pct" fill="#18181b" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Live sources: Jobicy {gaps.jobicy_count ?? 0} · Arbeitnow {gaps.arbeitnow_count ?? 0} · Remotive {gaps.remotive_count} · India feed: {gaps.india_source_status}
            </p>
            {gaps.have.length > 0 && (
              <div className="border-t border-zinc-200 pt-2 dark:border-zinc-800">
                <p className="text-[11px] font-medium text-emerald-700 dark:text-emerald-400 mb-1">
                  Skills you already have ({gaps.have.length} / {gaps.have.length + gaps.gaps.length} covered)
                </p>
                <div className="flex flex-wrap gap-1">
                  {gaps.have.map((sk) => <Badge key={sk} tone="emerald">{sk}</Badge>)}
                </div>
              </div>
            )}
          </Card>

          <Card className="p-4 sm:p-5 space-y-3">
            <h4 className="text-sm font-semibold">Recommended Free Resources</h4>
            <ul className="space-y-2 text-xs max-h-64 overflow-y-auto pr-1">
              {gaps.gaps.slice(0, 10).map((g) => (
                <li key={g.skill} className="flex items-center justify-between gap-2 rounded-lg border border-zinc-200 p-2 dark:border-zinc-800">
                  <div>
                    <span className="font-semibold capitalize">{g.skill}</span>
                    <span className="ml-2 text-[11px] text-zinc-500">{g.demand_pct}% ({g.demand_count}/{g.sample_size})</span>
                    {isSafeHttpsUrl(g.resource.url) && (
                      <a href={g.resource.url} target="_blank" rel="noreferrer" className="mt-0.5 flex items-center gap-1 text-[11px] underline text-zinc-700 dark:text-zinc-300">
                        {g.resource.title} ({g.resource.provider})
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </div>
                  <Badge tone="emerald">Free</Badge>
                </li>
              ))}
            </ul>
            {gaps.esco_related_terms.length > 0 && (
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                ESCO related competencies: {gaps.esco_related_terms.join(", ")}
              </p>
            )}
          </Card>

          <Card className="p-4 lg:col-span-2 text-[11px] text-zinc-500 dark:text-zinc-400 space-y-1">
            <p className="font-semibold text-zinc-700 dark:text-zinc-300">Data Sources & License Attribution</p>
            {gaps.attributions.map((a) => (
              <p key={a.name}>
                <a href={a.url} target="_blank" rel="noreferrer" className="underline font-medium">{a.name}</a>{" "}
                ({a.license}): {a.text}
              </p>
            ))}
          </Card>
        </div>
      )}

      <div className="space-y-3">
        <div className="flex items-center gap-2">
          <Map className="h-4 w-4 text-zinc-700 dark:text-zinc-300" />
          <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">Saved Learning Roadmaps</h3>
        </div>
        {roadmaps.length === 0 ? (
          <EmptyState title="No saved roadmaps yet" description="Run a skill gap check and click Save weekly roadmap to track progress week by week." />
        ) : (
          roadmaps.map((rm) => (
            <Card key={rm.id} className="p-4 sm:p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-semibold capitalize">{rm.target_role}</h4>
                  <p className="text-[11px] text-zinc-500">Progress: {rm.progress_pct}% · Sample: {rm.sample_size} jobs</p>
                </div>
                <button
                  type="button"
                  aria-label="Delete roadmap"
                  onClick={() =>
                    void api.deleteRoadmap(rm.id)
                      .then(loadRoadmaps)
                      .catch((err) => pushToast("error", "Delete Failed", err instanceof Error ? err.message : "Could not delete roadmap."))
                  }
                  className="rounded-md border border-rose-200 p-1.5 text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
                <div className="h-full bg-emerald-600 transition-all" style={{ width: `${rm.progress_pct}%` }} />
              </div>
              <ul className="space-y-1.5 text-xs">
                {rm.tasks.map((t) => (
                  <li key={t.id} className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <select
                        value={t.status}
                        aria-label={`Status for ${t.title}`}
                        onChange={(e) => void updateTask(t.id, e.target.value as "todo" | "in_progress" | "done")}
                        className="rounded border border-zinc-300 bg-white px-1.5 py-0.5 text-[10px] dark:border-zinc-700 dark:bg-zinc-950"
                      >
                        <option value="todo">To do</option>
                        <option value="in_progress">In progress</option>
                        <option value="done">Done</option>
                      </select>
                      {t.status === "done" ? (
                        <CheckSquare className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                      ) : (
                        <Square className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                      )}
                      <span className={`truncate ${t.status === "done" ? "line-through text-zinc-400" : ""}`}>
                        <span className="font-mono text-[10px] text-zinc-400 mr-1.5">W{t.week_no}</span>
                        {t.title}
                      </span>
                    </div>
                    {isSafeHttpsUrl(t.resource_url) && (
                      <a href={t.resource_url} target="_blank" rel="noreferrer" className="text-[11px] underline text-zinc-500 shrink-0">
                        Open
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          ))
        )}
      </div>
    </div>
  );
}
