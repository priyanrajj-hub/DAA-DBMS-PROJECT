import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Activity,
  Bot,
  ChevronDown,
  ChevronRight,
  DatabaseZap,
  FileSearch,
  RefreshCw,
  Search,
  Send,
  Sliders,
  Terminal,
  Trash2,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "../api/client";
import { CompanyLogo } from "../components/CompanyLogo";
import { StudentAvatar } from "../components/StudentAvatar";
import { useToast } from "../components/Toast";
import { Badge, Card, ErrorState, KpiCard, LoadingState } from "../components/UiPrimitives";
import type {
  AiBriefingResponse,
  AiChatResponse,
  AiProviderChoice,
  CategoryKind,
  PipelineIntelligence,
  RagHit,
  RagNamespace,
  RagSearchResponse,
  RagStatus,
  SqlTraceItem,
} from "../types/api";

interface ChatEntry {
  id: string;
  role: "user" | "assistant";
  content: string;
  provider_used?: string;
  model_used?: string;
  fallback_reason?: string | null;
  latency_ms?: number;
  hits?: RagHit[];
  sql_traces?: SqlTraceItem[];
}

const STARTER_PROMPTS: Record<CategoryKind, string[]> = {
  PLACEMENT: [
    "Which top-5 unplaced students have the highest CGPA in PLACEMENT and why are they blocked?",
    "Which companies still have vacant seats and what blocks applicants from filling them?",
    "Compare Greedy, MinCostMaxFlow, and Gale-Shapley on PLACEMENT with blocking pair counts.",
    "Which student branch or skill bridge unlocks the most seats according to the simulations?",
  ],
  INTERNSHIP: [
    "Summarize unplaced internship students and top vacant internship openings.",
    "Which internships have the highest applicants-per-seat competition ratio?",
    "Explain why Gale-Shapley has 0 blocking pairs vs MinCostMaxFlow in INTERNSHIP.",
  ],
  PROJECT: [
    "Which faculty guides still have open project capacity or lowest average rank?",
    "List students securing their #1 PROJECT preference under MinCostMaxFlow.",
    "What skills appear most often across PROJECT openings and ETL repairs?",
  ],
};

const NAMESPACE_LABELS: { id: RagNamespace; label: string }[] = [
  { id: "student", label: "Student Cohorts" },
  { id: "opening", label: "Openings" },
  { id: "algorithm_run", label: "Solver Runs" },
  { id: "etl_audit", label: "ETL Quality Logs" },
  { id: "knowledge", label: "DAA & DBMS Docs" },
];

function renderInlineSpans(text: string): React.ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-zinc-950 dark:text-zinc-50">
          {part.slice(2, -2)}
        </strong>
      );
    }
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded bg-zinc-200/70 px-1 py-0.5 font-mono text-[11px] text-zinc-900 dark:bg-zinc-800 dark:text-zinc-100"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function FormattedChatReply({ content }: { content: string }) {
  const lines = content.split("\n");
  return (
    <div className="space-y-1.5 text-[13px] leading-relaxed text-zinc-800 dark:text-zinc-200">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trimEnd();
        const trimmed = line.trim();
        if (!trimmed) {
          return <div key={idx} className="h-1" />;
        }
        if (trimmed === "---" || trimmed === "***") {
          return <hr key={idx} className="my-2 border-zinc-200 dark:border-zinc-800" />;
        }
        const headingMatch = trimmed.match(/^#{1,4}\s+(.+)$/);
        if (headingMatch) {
          return (
            <h4 key={idx} className="pt-1.5 text-[13px] font-semibold text-zinc-950 dark:text-zinc-50">
              {renderInlineSpans(headingMatch[1])}
            </h4>
          );
        }
        const bulletMatch = line.match(/^(\s*)(?:[-*]\s+)+(.+)$/);
        if (bulletMatch) {
          const nested = bulletMatch[1].length >= 2;
          return (
            <div key={idx} className={`flex items-start gap-2 ${nested ? "pl-5" : "pl-1.5"}`}>
              <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-zinc-400 dark:bg-zinc-500" />
              <div className="flex-1">{renderInlineSpans(bulletMatch[2])}</div>
            </div>
          );
        }
        return <p key={idx}>{renderInlineSpans(line)}</p>;
      })}
    </div>
  );
}

export function AiIntelligencePage({
  category,
  onSelectStudent,
  onSelectOpening,
}: {
  category: CategoryKind;
  onSelectStudent: (studentId: number) => void;
  onSelectOpening: (openingId: number) => void;
}) {
  const { pushToast } = useToast();
  const [tab, setTab] = useState<"intelligence" | "rag-chat">("intelligence");

  // Pipeline Intelligence state
  const [intel, setIntel] = useState<PipelineIntelligence | null>(null);
  const [ragStatus, setRagStatus] = useState<RagStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [briefing, setBriefing] = useState<AiBriefingResponse | null>(null);
  const [briefingLoading, setBriefingLoading] = useState(false);

  // RAG Chat & Vector Search state
  const [provider, setProvider] = useState<AiProviderChoice>("auto");
  const [messages, setMessages] = useState<ChatEntry[]>([]);
  const [input, setInput] = useState("");
  const [chatBusy, setChatBusy] = useState(false);
  const [expandedTraces, setExpandedTraces] = useState<Record<string, boolean>>({});
  const chatEndRef = useRef<HTMLDivElement | null>(null);

  const [ragQuery, setRagQuery] = useState("high CGPA unplaced students bottleneck");
  const [ragNs, setRagNs] = useState<RagNamespace | "">("");
  const [ragResults, setRagResults] = useState<RagSearchResponse | null>(null);
  const [ragBusy, setRagBusy] = useState(false);
  const [reindexBusy, setReindexBusy] = useState(false);

  const loadIntelligence = useCallback(async () => {
    setLoading(true);
    setError(null);
    setBriefing(null);
    try {
      const res = await api.getPipelineIntelligence(category);
      setIntel(res.intelligence);
      setRagStatus(res.rag_status);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load pipeline intelligence");
    } finally {
      setLoading(false);
    }
  }, [category]);

  useEffect(() => {
    void loadIntelligence();
  }, [loadIntelligence]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, chatBusy]);

  const handleGenerateBriefing = async () => {
    setBriefingLoading(true);
    try {
      const res = await api.generateAiBriefing(category, provider);
      setBriefing(res);
      pushToast(
        "success",
        "Executive Briefing Generated",
        `Synthesized via ${res.provider_used} (${res.model_used}).`
      );
    } catch (err) {
      pushToast("error", "Briefing Failed", err instanceof Error ? err.message : "Unable to generate briefing");
    } finally {
      setBriefingLoading(false);
    }
  };

  const handleReindex = async (mode: "auto" | "gemini" | "openai" | "local") => {
    setReindexBusy(true);
    try {
      const status = await api.reindexRag(mode);
      setRagStatus(status);
      const noteMsg = status.notes && status.notes.length > 0 ? ` (${status.notes[0].slice(0, 80)}...)` : "";
      pushToast(
        "success",
        "SQLite Vector DB Rebuilt",
        `Indexed ${status.total_chunks} chunks with ${status.embedding_model} in ${status.duration_ms ?? 0} ms${noteMsg}.`
      );
    } catch (err) {
      pushToast("error", "Reindex Failed", err instanceof Error ? err.message : "Reindex error");
    } finally {
      setReindexBusy(false);
    }
  };

  const handleVectorSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!ragQuery.trim()) return;
    setRagBusy(true);
    try {
      const res = await api.searchRag(ragQuery.trim(), 6, ragNs || null);
      setRagResults(res);
    } catch (err) {
      pushToast("error", "Vector Search Error", err instanceof Error ? err.message : "Search failed");
    } finally {
      setRagBusy(false);
    }
  };

  const handleSendChat = async (promptOverride?: string) => {
    const text = (promptOverride ?? input).trim();
    if (!text || chatBusy) return;

    const userMsg: ChatEntry = {
      id: `u-${Date.now()}`,
      role: "user",
      content: text,
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    if (!promptOverride) setInput("");
    setChatBusy(true);

    try {
      const res: AiChatResponse = await api.sendAiChat({
        messages: nextHistory.map((m) => ({ role: m.role, content: m.content })),
        kind: category,
        provider,
        top_k: 8,
        namespace: ragNs || null,
      });
      const botMsg: ChatEntry = {
        id: `a-${Date.now()}`,
        role: "assistant",
        content: res.reply,
        provider_used: res.provider_used,
        model_used: res.model_used,
        fallback_reason: res.fallback_reason,
        latency_ms: res.latency_ms,
        hits: res.rag.hits,
        sql_traces: res.sql_traces,
      };
      setMessages((prev) => [...prev, botMsg]);
      setRagResults(res.rag);
      if (res.fallback_reason) {
        pushToast("info", "Provider Fallback Active", `${res.provider_used}: using grounded fallback.`);
      }
    } catch (err) {
      pushToast("error", "Chat Request Failed", err instanceof Error ? err.message : "Error contacting AI engine");
    } finally {
      setChatBusy(false);
    }
  };

  if (loading && !intel) return <LoadingState label="Computing Pipeline Intelligence & loading Vector DB..." />;
  if (error || !intel) return <ErrorState message={error ?? "No diagnostics"} onRetry={loadIntelligence} />;

  const ov = intel.overview;
  const latestAssistant = [...messages].reverse().find((m) => m.role === "assistant");

  return (
    <div className="space-y-5">
      {/* Top Toolbar & View Switcher */}
      <Card className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
        <div
          role="tablist"
          aria-label="AI and Intelligence workspaces"
          className="inline-flex rounded-lg border border-zinc-200 bg-zinc-100/80 p-0.5 dark:border-zinc-800 dark:bg-zinc-900"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === "intelligence"}
            onClick={() => setTab("intelligence")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
              tab === "intelligence"
                ? "bg-white text-zinc-950 shadow-2xs dark:bg-zinc-800 dark:text-white"
                : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
            }`}
          >
            <Activity className="h-3.5 w-3.5" />
            Pipeline Intelligence
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "rag-chat"}
            onClick={() => setTab("rag-chat")}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition ${
              tab === "rag-chat"
                ? "bg-white text-zinc-950 shadow-2xs dark:bg-zinc-800 dark:text-white"
                : "text-zinc-600 hover:text-zinc-900 dark:text-zinc-400 dark:hover:text-zinc-200"
            }`}
          >
            <Bot className="h-3.5 w-3.5" />
            RAG Chatbot &amp; Vector DB
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 text-xs">
          {ragStatus && (
            <div className="flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-2.5 py-1 dark:border-zinc-800 dark:bg-zinc-900">
              <DatabaseZap className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              <span className="font-medium text-zinc-700 dark:text-zinc-300">
                {ragStatus.total_chunks} vectors
              </span>
              <span className="text-zinc-400">·</span>
              <span className="font-mono text-[11px] text-zinc-500">{ragStatus.embedding_model}</span>
            </div>
          )}

          <div className="flex items-center gap-1.5">
            <label htmlFor="ai-provider-select" className="text-zinc-500 dark:text-zinc-400">
              Model:
            </label>
            <select
              id="ai-provider-select"
              value={provider}
              onChange={(e) => setProvider(e.target.value as AiProviderChoice)}
              className="rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-xs font-medium text-zinc-900 focus:border-zinc-400 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-100"
            >
              <option value="auto">Auto (Gemini 3.5 Flash / OpenAI)</option>
              <option value="gemini">Gemini (gemini-3.5-flash-lite)</option>
              <option value="openai">OpenAI (gpt-4o-mini)</option>
            </select>
          </div>
        </div>
      </Card>

      {tab === "intelligence" && (
        <div className="space-y-5">
          {/* Pipeline Diagnostic KPIs */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <KpiCard
              label={`${category} Eligible Survival`}
              value={`${ov.preference_survival_pct}%`}
              subtext={`${ov.eligible_edges} of ${ov.total_preferences} prefs eligible (density ${ov.graph_density_pct}%)`}
              icon={<Sliders className="h-4 w-4" />}
            />
            <KpiCard
              label="Max-Flow vs Greedy Gain"
              value={`+${ov.reroute_gain_vs_greedy} seats`}
              subtext={`MCMF ${ov.placed_mcmf} vs Greedy ${ov.greedy_matched} · GS ${ov.gale_shapley_matched} (0 envy)`}
              icon={<Activity className="h-4 w-4" />}
            />
            <KpiCard
              label="Vacant Seat Capacity"
              value={`${ov.vacant_seats}`}
              subtext={`${intel.underfilled_openings.length} openings below capacity · ${ov.unplaced_mcmf} unplaced`}
              icon={<FileSearch className="h-4 w-4" />}
            />
            <KpiCard
              label="ETL Repairs & Imputation"
              value={ov.etl_repairs_total}
              subtext={`${ov.cgpa_imputed_students} branch-median CGPA imputations`}
              icon={<DatabaseZap className="h-4 w-4" />}
            />
          </div>

          {/* Executive Briefing Synthesizer */}
          <Card className="p-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                  Executive Pipeline Intelligence Brief ({category})
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Grounded synthesis combining SQLite root-cause diagnostics, counterfactual flow simulations, and LLM reasoning.
                </p>
              </div>
              <div className="flex items-center gap-2">
                {briefing && (
                  <Badge tone={briefing.provider_used === "gemini" ? "emerald" : "slate"}>
                    {briefing.provider_used} · {briefing.model_used}
                  </Badge>
                )}
                <button
                  type="button"
                  onClick={handleGenerateBriefing}
                  disabled={briefingLoading}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3.5 py-2 text-xs font-medium text-white transition hover:bg-zinc-800 disabled:opacity-60 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${briefingLoading ? "animate-spin" : ""}`} />
                  {briefing ? "Regenerate Briefing" : "Generate AI Briefing"}
                </button>
              </div>
            </div>

            {briefing ? (
              <div className="mt-4 whitespace-pre-line rounded-lg border border-zinc-200 bg-zinc-50/70 p-4 text-[13px] leading-relaxed text-zinc-800 dark:border-zinc-800 dark:bg-zinc-900/60 dark:text-zinc-200">
                {briefing.briefing}
              </div>
            ) : (
              <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-dashed border-zinc-200 px-4 py-3 text-xs text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                <span>
                  {intel.what_if_simulations[0]
                    ? `Top detected counterfactual lever: "${intel.what_if_simulations[0].label}" (+${intel.what_if_simulations[0].delta_seats} seats under MinCostMaxFlow).`
                    : "Click Generate AI Briefing to synthesize structural bottlenecks and policy interventions."}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setTab("rag-chat");
                  }}
                  className="font-medium text-zinc-900 underline decoration-zinc-300 underline-offset-4 hover:decoration-zinc-900 dark:text-zinc-100 dark:decoration-zinc-700"
                >
                  Inspect interactively in RAG Chat →
                </button>
              </div>
            )}
          </Card>

          {/* Counterfactual Policy Simulator + Root Cause Breakdown */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
            <Card className="p-5 lg:col-span-7">
              <div className="mb-3 flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                    Counterfactual What-If Policy Simulator (MinCostMaxFlow)
                  </h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Real in-memory DAA re-solves evaluating marginal placements unlocked by rule relaxations
                  </p>
                </div>
                <Badge tone="emerald">Baseline: {ov.placed_mcmf} seats</Badge>
              </div>

              <div className="space-y-2.5">
                {intel.what_if_simulations.map((sim) => (
                  <div
                    key={sim.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-zinc-200 bg-zinc-50/60 px-3.5 py-2.5 dark:border-zinc-800 dark:bg-zinc-900/50"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                        {sim.label}
                      </div>
                      <div className="mt-0.5 text-[11px] text-zinc-500 dark:text-zinc-400">
                        {sim.description}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-3 text-right">
                      <div>
                        <div className="text-xs font-mono font-semibold text-zinc-900 dark:text-zinc-100">
                          {sim.baseline_matched} → {sim.simulated_matched}
                        </div>
                        <div className="text-[10px] text-zinc-500">
                          {sim.simulated_edges} edges · avg #{sim.simulated_avg_rank ?? "–"}
                        </div>
                      </div>
                      <Badge tone={sim.delta_seats > 0 ? "emerald" : "slate"}>
                        +{sim.delta_seats} seats
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            </Card>

            <Card className="p-5 lg:col-span-5">
              <div className="mb-3">
                <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                  Unplaced Student Root-Cause Breakdown
                </h2>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Primary structural blocker across {ov.unplaced_mcmf} unplaced students in {category}
                </p>
              </div>

              <div className="h-[220px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={intel.root_cause_breakdown}
                    layout="vertical"
                    margin={{ top: 4, right: 20, left: 4, bottom: 4 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#e4e4e7" horizontal={false} />
                    <XAxis type="number" tick={{ fontSize: 11, fill: "#71717a" }} allowDecimals={false} />
                    <YAxis
                      type="category"
                      dataKey="cause"
                      width={135}
                      tick={{ fontSize: 11, fill: "#52525b" }}
                    />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: "#18181b",
                        borderColor: "#27272a",
                        borderRadius: "8px",
                        fontSize: "12px",
                        color: "#f4f4f5",
                      }}
                    />
                    <Bar dataKey="count" name="Students" radius={[0, 4, 4, 0]}>
                      {intel.root_cause_breakdown.map((entry, idx) => (
                        <Cell
                          key={entry.cause}
                          fill={
                            idx === 0
                              ? "#d97706"
                              : entry.cause === "Capacity Constrained"
                                ? "#0284c7"
                                : "#18181b"
                          }
                        />
                      ))}
                    </Bar>
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Card>
          </div>

          {/* Detailed Bottleneck & Unplaced Tables */}
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <Card className="overflow-hidden">
              <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-3.5 dark:border-zinc-800">
                <div>
                  <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                    Underfilled Openings &amp; Rejection Audit
                  </h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Why preferred candidates failed eligibility rules on vacant seats
                  </p>
                </div>
                <Badge tone="amber">{intel.underfilled_openings.length} vacant roles</Badge>
              </div>
              <div className="max-h-[340px] overflow-x-auto overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-zinc-50 text-[11px] font-medium text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400">
                    <tr>
                      <th className="px-4 py-2.5">Opening</th>
                      <th className="px-3 py-2.5 text-right">Seats</th>
                      <th className="px-3 py-2.5 text-right">CGPA Blk</th>
                      <th className="px-3 py-2.5 text-right">Skill Blk</th>
                      <th className="px-3 py-2.5 text-right">Branch Blk</th>
                      <th className="px-4 py-2.5">Primary Blocker</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                    {intel.underfilled_openings.map((u) => (
                      <tr
                        key={u.opening_id}
                        onClick={() => onSelectOpening(u.opening_id)}
                        className="cursor-pointer transition hover:bg-zinc-50 dark:hover:bg-zinc-900/60"
                      >
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-2.5">
                            <CompanyLogo
                              orgName={u.org_name}
                              logoUrl={u.logo_url}
                              brandColor={u.brand_color}
                              kind={category}
                              size="sm"
                            />
                            <div>
                              <div className="font-medium text-zinc-900 dark:text-zinc-100">
                                {u.org_name}
                              </div>
                              <div className="text-[11px] text-zinc-500">
                                Min {u.min_cgpa} · {u.preferred_applicants} preferred
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums">
                          {u.filled}/{u.capacity}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-zinc-600 dark:text-zinc-300">
                          {u.blocked_by_cgpa}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-zinc-600 dark:text-zinc-300">
                          {u.blocked_by_skill}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-zinc-600 dark:text-zinc-300">
                          {u.blocked_by_branch}
                        </td>
                        <td className="px-4 py-2.5">
                          <Badge tone={u.dominant_bottleneck === "CGPA Cutoff" ? "rose" : "amber"}>
                            {u.dominant_bottleneck}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>

            <Card className="overflow-hidden">
              <div className="flex items-center justify-between border-b border-zinc-200 px-5 py-3.5 dark:border-zinc-800">
                <div>
                  <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                    High-CGPA Unplaced Triage
                  </h2>
                  <p className="text-xs text-zinc-500 dark:text-zinc-400">
                    Highest-merit unplaced candidates sorted by CGPA descending
                  </p>
                </div>
                <Badge tone="slate">Top 10</Badge>
              </div>
              <div className="max-h-[340px] overflow-x-auto overflow-y-auto">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-zinc-50 text-[11px] font-medium text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400">
                    <tr>
                      <th className="px-4 py-2.5">Student</th>
                      <th className="px-3 py-2.5">Branch</th>
                      <th className="px-3 py-2.5 text-right">CGPA</th>
                      <th className="px-3 py-2.5 text-right">Valid Edges</th>
                      <th className="px-4 py-2.5">Primary Blocker</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/80">
                    {intel.top_unplaced_high_cgpa.map((s) => (
                      <tr
                        key={s.student_id}
                        onClick={() => onSelectStudent(s.student_id)}
                        className="cursor-pointer transition hover:bg-zinc-50 dark:hover:bg-zinc-900/60"
                      >
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-2.5">
                            <StudentAvatar name={s.name} studentId={s.student_id} size="xs" />
                            <div>
                              <div className="font-medium text-zinc-900 dark:text-zinc-100">
                                {s.name}
                              </div>
                              <div className="font-mono text-[11px] text-zinc-500">{s.roll_no}</div>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-2.5">
                          <Badge tone="slate">{s.branch}</Badge>
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono font-semibold tabular-nums">
                          {s.cgpa.toFixed(2)}
                        </td>
                        <td className="px-3 py-2.5 text-right font-mono tabular-nums text-zinc-600 dark:text-zinc-300">
                          {s.eligible_edges}
                        </td>
                        <td className="px-4 py-2.5">
                          <Badge
                            tone={
                              s.primary_blocker === "Capacity Constrained"
                                ? "cyan"
                                : s.primary_blocker === "Branch Restriction"
                                  ? "amber"
                                  : "rose"
                            }
                          >
                            {s.primary_blocker}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>
        </div>
      )}

      {tab === "rag-chat" && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
          {/* Left: Agentic RAG + SQL Chat */}
          <Card className="flex h-[680px] flex-col overflow-hidden lg:col-span-8">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 px-4 py-3 dark:border-zinc-800">
              <div className="flex items-center gap-2">
                <Bot className="h-4 w-4 text-zinc-700 dark:text-zinc-300" />
                <span className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                  AllocIQ Grounded Placement Advisor
                </span>
                <Badge tone="slate">{category}</Badge>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  RAG Top-8 + Read-Only SQL Tool
                </span>
                {messages.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setMessages([])}
                    className="inline-flex items-center gap-1 rounded-md border border-zinc-200 px-2 py-1 text-[11px] text-zinc-600 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-400 dark:hover:bg-zinc-800"
                  >
                    <Trash2 className="h-3 w-3" />
                    Clear
                  </button>
                )}
              </div>
            </div>

            {/* Chat Message Stream */}
            <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-5">
              {messages.length === 0 ? (
                <div className="flex h-full flex-col justify-center gap-5">
                  <div className="max-w-lg space-y-1.5">
                    <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                      Ask about students, eligibility gaps, solver trade-offs, or ETL logs
                    </h3>
                    <p className="text-xs leading-relaxed text-zinc-500 dark:text-zinc-400">
                      Every question retrieves top semantic chunks from SQLite <code className="rounded bg-zinc-100 px-1 py-0.5 font-mono text-[11px] dark:bg-zinc-800">rag_chunks</code> and allows the advisor to run read-only SQL queries against the normalized 3NF schema before replying.
                    </p>
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    {STARTER_PROMPTS[category].map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => void handleSendChat(prompt)}
                        className="rounded-xl border border-zinc-200 bg-zinc-50/80 p-3 text-left text-xs font-medium text-zinc-700 transition hover:border-zinc-400 hover:bg-white dark:border-zinc-800 dark:bg-zinc-900/70 dark:text-zinc-300 dark:hover:border-zinc-600 dark:hover:bg-zinc-900"
                      >
                        {prompt}
                      </button>
                    ))}
                  </div>
                </div>
              ) : (
                messages.map((msg) => {
                  if (msg.role === "user") {
                    return (
                      <div key={msg.id} className="flex justify-end">
                        <div className="max-w-[82%] rounded-xl bg-zinc-900 px-4 py-2.5 text-xs leading-relaxed text-white dark:bg-zinc-100 dark:text-zinc-900">
                          {msg.content}
                        </div>
                      </div>
                    );
                  }
                  const traceOpen = Boolean(expandedTraces[msg.id]);
                  return (
                    <div
                      key={msg.id}
                      className="space-y-2.5 rounded-xl border border-zinc-200 bg-zinc-50/70 p-4 dark:border-zinc-800 dark:bg-zinc-900/60"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <Badge tone={msg.provider_used === "gemini" ? "emerald" : "slate"}>
                            {msg.provider_used} · {msg.model_used}
                          </Badge>
                          {msg.latency_ms !== undefined && (
                            <span className="text-[11px] font-mono text-zinc-500">
                              {msg.latency_ms.toFixed(0)} ms
                            </span>
                          )}
                          {msg.hits && (
                            <span className="text-[11px] text-zinc-500">
                              · {msg.hits.length} RAG hits
                            </span>
                          )}
                        </div>
                        {msg.sql_traces && msg.sql_traces.length > 0 && (
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedTraces((prev) => ({ ...prev, [msg.id]: !traceOpen }))
                            }
                            className="inline-flex items-center gap-1 rounded-md border border-zinc-200 bg-white px-2 py-0.5 text-[11px] font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-300"
                          >
                            {traceOpen ? <ChevronDown className="h-3 w-3" /> : <ChevronRight className="h-3 w-3" />}
                            <Terminal className="h-3 w-3" />
                            {msg.sql_traces.length} SQL {msg.sql_traces.length === 1 ? "query" : "queries"}
                          </button>
                        )}
                      </div>

                      {msg.fallback_reason && (
                        <div className="rounded-md border border-amber-200 bg-amber-50/80 px-2.5 py-1.5 text-[11px] text-amber-900 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200">
                          {msg.fallback_reason}
                        </div>
                      )}

                      <FormattedChatReply content={msg.content} />

                      {traceOpen && msg.sql_traces && msg.sql_traces.length > 0 && (
                        <div className="space-y-2 border-t border-zinc-200 pt-2.5 dark:border-zinc-800">
                          {msg.sql_traces.map((tr, i) => (
                            <div
                              key={i}
                              className="rounded-lg border border-zinc-200 bg-white p-2.5 font-mono text-[11px] dark:border-zinc-800 dark:bg-zinc-950"
                            >
                              <div className="flex items-center justify-between text-zinc-500">
                                <span>SQL Query #{i + 1}</span>
                                <span>
                                  {tr.error ? "Error" : `${tr.row_count ?? 0} rows · ${tr.runtime_ms ?? 0} ms`}
                                </span>
                              </div>
                              <pre className="mt-1 overflow-x-auto whitespace-pre-wrap text-zinc-800 dark:text-zinc-200">
                                {tr.sql}
                              </pre>
                              {tr.error && <p className="mt-1 text-rose-600">{tr.error}</p>}
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
              {chatBusy && (
                <div className="flex items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                  <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                  Retrieving vector chunks &amp; executing SQL checks...
                </div>
              )}
              <div ref={chatEndRef} />
            </div>

            {/* Composer */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                void handleSendChat();
              }}
              className="border-t border-zinc-200 bg-zinc-50/70 p-3 dark:border-zinc-800 dark:bg-zinc-900/50"
            >
              <div className="flex items-end gap-2">
                <textarea
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && !e.shiftKey) {
                      e.preventDefault();
                      void handleSendChat();
                    }
                  }}
                  rows={2}
                  placeholder={`Ask AllocIQ AI about ${category} placements, eligibility blockers, or SQL metrics...`}
                  className="flex-1 resize-none rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs text-zinc-900 placeholder:text-zinc-400 focus:border-zinc-400 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                />
                <button
                  type="submit"
                  disabled={chatBusy || !input.trim()}
                  className="inline-flex h-9 items-center gap-1.5 rounded-lg bg-zinc-900 px-3.5 text-xs font-medium text-white transition hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
                >
                  <Send className="h-3.5 w-3.5" />
                  Send
                </button>
              </div>
            </form>
          </Card>

          {/* Right: SQLite Vector DB Status & Live Semantic Search Inspector */}
          <div className="space-y-4 lg:col-span-4">
            <Card className="p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h2 className="flex items-center gap-1.5 text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                    <span>SQLite Vector DB</span>
                    <code className="rounded bg-zinc-100 px-1.5 py-0.5 font-mono text-[11px] font-medium text-zinc-600 dark:bg-zinc-800 dark:text-zinc-300">
                      rag_chunks
                    </code>
                  </h2>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    Portable single-file dense vector table ({ragStatus?.embedding_dim ?? 256}-d BLOBs)
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void handleReindex("auto")}
                  disabled={reindexBusy}
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1 text-[11px] font-medium text-zinc-800 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
                >
                  <RefreshCw className={`h-3 w-3 ${reindexBusy ? "animate-spin" : ""}`} />
                  Reindex
                </button>
              </div>

              {ragStatus && (
                <div className="mt-3 space-y-3">
                  <div className="flex flex-wrap gap-1.5">
                    {NAMESPACE_LABELS.map((ns) => (
                      <Badge key={ns.id} tone="slate">
                        {ns.label}: {ragStatus.namespaces[ns.id] ?? 0}
                      </Badge>
                    ))}
                  </div>
                  <div className="flex items-center justify-between rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-[11px] dark:border-zinc-800 dark:bg-zinc-900/50">
                    <span className="text-zinc-500">Providers</span>
                    <div className="flex items-center gap-2.5 font-medium">
                      <span className="inline-flex items-center gap-1 text-zinc-700 dark:text-zinc-300">
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            ragStatus.providers.gemini_configured ? "bg-emerald-500" : "bg-zinc-400"
                          }`}
                        />
                        Gemini
                      </span>
                      <span className="inline-flex items-center gap-1 text-zinc-700 dark:text-zinc-300">
                        <span
                          className={`h-1.5 w-1.5 rounded-full ${
                            ragStatus.providers.openai_configured ? "bg-sky-500" : "bg-zinc-400"
                          }`}
                        />
                        OpenAI
                      </span>
                    </div>
                  </div>
                </div>
              )}
            </Card>

            <Card className="flex h-[510px] flex-col overflow-hidden p-4">
              <div className="mb-3">
                <h3 className="text-xs font-semibold text-zinc-950 dark:text-zinc-50">
                  Vector Retrieval &amp; Citation Inspector
                </h3>
                <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                  Test hybrid cosine + lexical search directly or inspect citations from chat
                </p>
              </div>

              <form onSubmit={handleVectorSearch} className="space-y-2">
                <div className="relative">
                  <Search className="pointer-events-none absolute top-2.5 left-2.5 h-3.5 w-3.5 text-zinc-400" />
                  <input
                    type="text"
                    value={ragQuery}
                    onChange={(e) => setRagQuery(e.target.value)}
                    placeholder="Search students, openings, ETL, DAA..."
                    className="w-full rounded-lg border border-zinc-200 bg-white py-1.5 pr-3 pl-8 text-xs text-zinc-900 focus:border-zinc-400 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                  />
                </div>
                <div className="flex items-center gap-2">
                  <select
                    aria-label="Filter RAG namespace"
                    value={ragNs}
                    onChange={(e) => setRagNs(e.target.value as RagNamespace | "")}
                    className="flex-1 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-[11px] text-zinc-800 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-200"
                  >
                    <option value="">All Namespaces</option>
                    {NAMESPACE_LABELS.map((ns) => (
                      <option key={ns.id} value={ns.id}>
                        {ns.label}
                      </option>
                    ))}
                  </select>
                  <button
                    type="submit"
                    disabled={ragBusy}
                    className="rounded-lg bg-zinc-900 px-3 py-1.5 text-[11px] font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900"
                  >
                    {ragBusy ? "..." : "Query DB"}
                  </button>
                </div>
              </form>

              <div className="mt-3 flex-1 space-y-2 overflow-y-auto pr-1">
                {(ragResults?.hits ?? latestAssistant?.hits ?? []).map((h) => (
                  <div
                    key={h.chunk_id}
                    className="rounded-lg border border-zinc-200 bg-zinc-50/70 p-2.5 text-[11px] dark:border-zinc-800 dark:bg-zinc-900/50"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <Badge tone="cyan">{h.namespace}</Badge>
                      <span className="font-mono text-[10px] text-zinc-500">
                        sim {h.score.toFixed(3)} · cos {h.cosine_score.toFixed(2)}
                      </span>
                    </div>
                    <div className="mt-1 font-semibold text-zinc-900 dark:text-zinc-100">
                      {h.title}
                    </div>
                    <p className="mt-0.5 line-clamp-3 leading-relaxed text-zinc-600 dark:text-zinc-400">
                      {h.content}
                    </p>
                  </div>
                ))}
                {!(ragResults?.hits ?? latestAssistant?.hits)?.length && (
                  <div className="flex h-40 items-center justify-center rounded-lg border border-dashed border-zinc-200 p-4 text-center text-[11px] text-zinc-400 dark:border-zinc-800">
                    Run a vector query or send a chat question to inspect scored retrieval chunks.
                  </div>
                )}
              </div>
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}
