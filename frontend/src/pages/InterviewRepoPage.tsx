import React, { useCallback, useEffect, useState } from "react";
import {
  BookOpen,
  Bot,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Plus,
  Search,
  Send,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { api } from "../api/client";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../components/Toast";
import { Badge, Card, EmptyState, ErrorState, LoadingState } from "../components/UiPrimitives";

type ExpRow = Awaited<ReturnType<typeof api.listExperiences>>["experiences"][number];
type MyExpRow = Awaited<ReturnType<typeof api.listMyExperiences>>["experiences"][number];
type StaffExpRow = Awaited<ReturnType<typeof api.staffListExperiences>>["experiences"][number];
type ReportData = Awaited<ReturnType<typeof api.staffExperienceReports>>;
type RagResult = Awaited<ReturnType<typeof api.askExperienceRepo>>;

const STAFF_ROLES = new Set(["professor", "trainer", "coordinator", "placement_officer", "principal", "admin"]);

export function InterviewRepoPage() {
  const { profile, serverFlags } = useAuth();
  const { pushToast } = useToast();
  const isStaff = Boolean(profile?.role && STAFF_ROLES.has(profile.role));
  const [subTab, setSubTab] = useState<"browse" | "rag" | "submit" | "staff">("browse");

  // Browse state
  const [items, setItems] = useState<ExpRow[]>([]);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [filters, setFilters] = useState({ q: "", company: "", role: "", difficulty: "", technology: "", topic: "", round_type: "" });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // RAG state
  const [ragQ, setRagQ] = useState("");
  const [ragCompany, setRagCompany] = useState("");
  const [ragRole, setRagRole] = useState("");
  const [ragIncludeAi, setRagIncludeAi] = useState(false);
  const [ragBusy, setRagBusy] = useState(false);
  const [ragResult, setRagResult] = useState<RagResult | null>(null);

  // Submit state
  const [myItems, setMyItems] = useState<MyExpRow[]>([]);
  const [roundsDraft, setRoundsDraft] = useState<{ round_name: string; round_type: string; summary: string }[]>([
    { round_name: "Round 1", round_type: "Online Assessment", summary: "" },
  ]);
  const [practiceQ, setPracticeQ] = useState<{ question: string; topic: string; company: string; role: string; difficulty: string } | null>(null);
  const [practiceAns, setPracticeAns] = useState("");
  const [practiceBusy, setPracticeBusy] = useState(false);
  const [practiceEval, setPracticeEval] = useState<Awaited<ReturnType<typeof api.practiceExperienceAnswer>> | null>(null);
  const [draft, setDraft] = useState({
    company_name: "",
    role_title: "",
    department: "CSE",
    batch_year: "2026",
    difficulty: "medium",
    outcome: "selected",
    topics: "",
    technologies: "",
    technical_questions: "",
    hr_questions: "",
    round_summary: "",
    prep_tips: "",
    overall_experience: "",
    is_anonymous: true,
  });
  const [submitting, setSubmitting] = useState(false);

  // Staff state
  const [staffItems, setStaffItems] = useState<StaffExpRow[]>([]);
  const [report, setReport] = useState<ReportData | null>(null);

  const loadBrowse = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listExperiences(filters);
      setItems(res.experiences);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load interview repository.");
    } finally {
      setLoading(false);
    }
  }, [filters]);

  const loadMine = useCallback(async () => {
    try {
      const res = await api.listMyExperiences();
      setMyItems(res.experiences);
    } catch {
      setMyItems([]);
    }
  }, []);

  const loadStaff = useCallback(async () => {
    if (!isStaff) return;
    setLoading(true);
    setError(null);
    try {
      const [sRes, rRes] = await Promise.all([api.staffListExperiences(), api.staffExperienceReports()]);
      setStaffItems(sRes.experiences);
      setReport(rRes);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load staff reports.");
    } finally {
      setLoading(false);
    }
  }, [isStaff]);

  useEffect(() => {
    if (subTab === "browse") void loadBrowse();
    else if (subTab === "submit") { setLoading(false); void loadMine(); }
    else if (subTab === "staff") void loadStaff();
    else setLoading(false);
  }, [subTab, loadBrowse, loadMine, loadStaff]);

  const handleAskRag = async (e: React.FormEvent) => {
    e.preventDefault();
    if (ragQ.trim().length < 3) return;
    setRagBusy(true);
    try {
      const res = await api.askExperienceRepo(ragQ.trim(), ragCompany.trim(), ragRole.trim(), ragIncludeAi);
      setRagResult(res);
    } catch (err) {
      pushToast("error", "Assistant Error", err instanceof Error ? err.message : "Could not query repository.");
    } finally {
      setRagBusy(false);
    }
  };

  const handleSubmitExp = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const rounds = roundsDraft
        .filter((r) => r.summary.trim().length > 0)
        .map((r, idx) => ({ round_name: r.round_name.trim() || `Round ${idx + 1}`, round_type: r.round_type, summary: r.summary.trim() }));
      const res = await api.submitExperience({
        company_name: draft.company_name,
        role_title: draft.role_title,
        department: draft.department,
        batch_year: draft.batch_year ? Number(draft.batch_year) : null,
        rounds,
        topics: draft.topics.split(",").map((s) => s.trim()).filter(Boolean),
        technologies: draft.technologies.split(",").map((s) => s.trim()).filter(Boolean),
        technical_questions: draft.technical_questions.split("\n").map((s) => s.trim()).filter(Boolean),
        hr_questions: draft.hr_questions.split("\n").map((s) => s.trim()).filter(Boolean),
        difficulty: draft.difficulty,
        outcome: draft.outcome,
        prep_tips: draft.prep_tips,
        overall_experience: draft.overall_experience,
        is_anonymous: draft.is_anonymous,
      });
      pushToast("success", "Feedback Submitted", res.message);
      setDraft({ ...draft, company_name: "", role_title: "", topics: "", technologies: "", technical_questions: "", hr_questions: "", round_summary: "", prep_tips: "", overall_experience: "" });
      setRoundsDraft([{ round_name: "Round 1", round_type: "Online Assessment", summary: "" }]);
      await loadMine();
    } catch (err) {
      pushToast("error", "Submit Failed", err instanceof Error ? err.message : "Could not submit experience.");
    } finally {
      setSubmitting(false);
    }
  };

  const inputCls =
    "w-full rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs text-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-zinc-950 dark:text-zinc-50">
            <BookOpen className="h-4 w-4" />
            Interview Experience Repository &amp; AI Prep Assistant
          </h3>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            Anonymized senior placement feedback with full-text search, verification workflow, and RAG Q&amp;A grounded solely in campus experiences (Problem 14.008).
          </p>
        </div>
        <div className="inline-flex flex-wrap rounded-lg border border-zinc-200 bg-zinc-100/80 p-0.5 text-xs dark:border-zinc-800 dark:bg-zinc-900">
          {([
            ["browse", "Search Repository"],
            ["rag", "AI Prep Assistant"],
            ["submit", "Share Experience"],
            ...(isStaff ? [["staff", "Moderation & Reports"] as const] : []),
          ] as const).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`rounded-md px-3 py-1 font-medium ${subTab === id ? "bg-white text-zinc-950 shadow-2xs dark:bg-zinc-800 dark:text-white" : "text-zinc-600 dark:text-zinc-400"}`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {error && <ErrorState message={error} onRetry={() => void (subTab === "staff" ? loadStaff() : loadBrowse())} />}

      {subTab === "browse" && (
        <div className="space-y-4">
          <Card className="p-4 space-y-2.5">
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
              <input className={inputCls} placeholder="Keyword search (e.g. trees, window functions)…" value={filters.q} onChange={(e) => setFilters({ ...filters, q: e.target.value })} />
              <input className={inputCls} placeholder="Company (e.g. Zoho, Amazon)" value={filters.company} onChange={(e) => setFilters({ ...filters, company: e.target.value })} />
              <input className={inputCls} placeholder="Role (e.g. SDE, Data Analyst)" value={filters.role} onChange={(e) => setFilters({ ...filters, role: e.target.value })} />
              <input className={inputCls} placeholder="Technology (e.g. python, sql)" value={filters.technology} onChange={(e) => setFilters({ ...filters, technology: e.target.value })} />
              <input className={inputCls} placeholder="Topic (e.g. DSA, OOP)" value={filters.topic} onChange={(e) => setFilters({ ...filters, topic: e.target.value })} />
              <input className={inputCls} placeholder="Round type (e.g. Coding, HR)" value={filters.round_type} onChange={(e) => setFilters({ ...filters, round_type: e.target.value })} />
              <select aria-label="Filter difficulty" className={inputCls} value={filters.difficulty} onChange={(e) => setFilters({ ...filters, difficulty: e.target.value })}>
                <option value="">All difficulties</option>
                <option value="easy">Easy</option>
                <option value="medium">Medium</option>
                <option value="hard">Hard</option>
              </select>
              <button type="button" onClick={() => void loadBrowse()} className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900">
                <Search className="h-3.5 w-3.5" /> Search
              </button>
            </div>
          </Card>

          {loading ? (
            <LoadingState label="Searching anonymized repository…" />
          ) : items.length === 0 ? (
            <EmptyState title="No verified experiences matched" description="Broaden your filters or ask seniors to share feedback in Share Experience." />
          ) : (
            <div className="space-y-3">
              {items.map((exp) => {
                const open = expandedId === exp.id;
                return (
                  <Card key={exp.id} className="p-4 space-y-2.5 text-xs">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <h4 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                            {exp.company_name} — {exp.role_title}
                          </h4>
                          {exp.is_demo && <Badge tone="amber">DEMO</Badge>}
                          <Badge tone={exp.difficulty === "hard" ? "rose" : exp.difficulty === "medium" ? "amber" : "emerald"}>{exp.difficulty}</Badge>
                          <Badge tone={exp.outcome === "selected" ? "emerald" : "slate"}>{exp.outcome}</Badge>
                        </div>
                        <p className="mt-0.5 text-[11px] text-zinc-500">
                          Anonymous contributor · {[exp.department, exp.batch_year ? `Batch ${exp.batch_year}` : null].filter(Boolean).join(" · ") || "Verified"}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setExpandedId(open ? null : exp.id)}
                        className="inline-flex items-center gap-1 rounded-md border border-zinc-300 px-2.5 py-1 text-[11px] hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                      >
                        {open ? <>Hide details <ChevronUp className="h-3 w-3" /></> : <>View questions &amp; tips <ChevronDown className="h-3 w-3" /></>}
                      </button>
                    </div>
                    <div className="flex flex-wrap gap-1">
                      {exp.technologies.map((t) => <Badge key={t} tone="slate">{t}</Badge>)}
                      {exp.topics.map((t) => <Badge key={t} tone="slate">#{t}</Badge>)}
                    </div>
                    {open && (
                      <div className="space-y-3 border-t border-zinc-200 pt-3 dark:border-zinc-800">
                        {exp.rounds_json.length > 0 && (
                          <div className="space-y-1">
                            <p className="font-semibold">Interview Rounds</p>
                            <ul className="space-y-1 text-zinc-600 dark:text-zinc-400">
                              {exp.rounds_json.map((r, i) => (
                                <li key={i}>• <strong>{r.round_name} ({r.round_type}):</strong> {r.summary}</li>
                              ))}
                            </ul>
                          </div>
                        )}
                        {exp.technical_questions.length > 0 && (
                          <div className="space-y-1">
                            <p className="font-semibold">Technical Questions Asked</p>
                            <ul className="space-y-1.5 text-zinc-700 dark:text-zinc-300">
                              {exp.technical_questions.map((q, i) => (
                                <li key={i} className="flex flex-wrap items-center justify-between gap-2">
                                  <span>• {q}</span>
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setPracticeQ({ question: q, topic: exp.topics[0] || exp.technologies[0] || "technical", company: exp.company_name, role: exp.role_title, difficulty: exp.difficulty });
                                      setPracticeAns("");
                                      setPracticeEval(null);
                                    }}
                                    className="rounded border border-zinc-300 px-2 py-0.5 text-[10px] hover:bg-zinc-100 dark:border-zinc-700"
                                  >
                                    Practice Q&amp;A
                                  </button>
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}
                        {exp.hr_questions.length > 0 && (
                          <div className="space-y-1">
                            <p className="font-semibold">HR / Behavioral Questions</p>
                            <ul className="space-y-1 text-zinc-700 dark:text-zinc-300">
                              {exp.hr_questions.map((q, i) => <li key={i}>• {q}</li>)}
                            </ul>
                          </div>
                        )}
                        {exp.prep_tips && (
                          <div className="rounded-lg bg-zinc-50 p-2.5 text-zinc-700 dark:bg-zinc-900 dark:text-zinc-300">
                            <p className="font-semibold mb-0.5">Preparation Tips</p>
                            <p>{exp.prep_tips}</p>
                          </div>
                        )}
                        {exp.overall_experience && <p className="text-zinc-600 dark:text-zinc-400">{exp.overall_experience}</p>}
                      </div>
                    )}
                  </Card>
                );
              })}
            </div>
          )}
        </div>
      )}

      {subTab === "rag" && (
        <div className="space-y-4">
          <Card className="p-4 sm:p-5">
            <form onSubmit={handleAskRag} className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="flex items-center gap-1.5 text-sm font-semibold">
                  <Bot className="h-4 w-4" /> AI Preparation Assistant (Repository RAG)
                </h4>
                <Badge tone="slate">Strictly grounded on verified feedback</Badge>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <input className={inputCls} placeholder="Optional company filter (e.g. Zoho)" value={ragCompany} onChange={(e) => setRagCompany(e.target.value)} />
                <input className={inputCls} placeholder="Optional role filter (e.g. Data Analyst)" value={ragRole} onChange={(e) => setRagRole(e.target.value)} />
              </div>
              <div className="flex flex-wrap gap-2">
                <input
                  required
                  minLength={3}
                  className={`${inputCls} flex-1 min-w-[220px]`}
                  placeholder="Ask e.g. 'What SQL & DSA questions came up in Amazon or Deloitte interviews?'"
                  value={ragQ}
                  onChange={(e) => setRagQ(e.target.value)}
                />
                <button type="submit" disabled={ragBusy} className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900">
                  <Send className="h-3.5 w-3.5" /> {ragBusy ? "Thinking…" : "Ask Assistant"}
                </button>
              </div>
              <label className="inline-flex items-center gap-2 text-[11px] text-zinc-500">
                <input type="checkbox" checked={ragIncludeAi} onChange={(e) => setRagIncludeAi(e.target.checked)} disabled={!profile?.ai_consent || !serverFlags.ai_configured} />
                Use Gemini RAG synthesis (requires AI consent in Profile &amp; server key; falls back cleanly to deterministic grounded Q&amp;A).
              </label>
            </form>
          </Card>

          {ragResult && (
            <div className="grid gap-4 lg:grid-cols-3">
              <Card className="p-4 space-y-3 lg:col-span-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="font-semibold">Grounded Preparation Guidance</h4>
                  <div className="flex gap-1.5">
                    {ragResult.insufficient_data && <Badge tone="amber">Abstained — low match</Badge>}
                    <Badge tone={ragResult.ai_used ? "emerald" : "slate"}>
                      {ragResult.ai_used ? "Gemini + Hybrid RRF" : "Hybrid RRF (Lexical + Vector)"}
                    </Badge>
                  </div>
                </div>
                <p className="whitespace-pre-wrap leading-relaxed text-zinc-800 dark:text-zinc-200">{ragResult.answer}</p>
                {ragResult.topic_guidance.length > 0 && (
                  <div className="space-y-1.5 border-t border-zinc-200 pt-2.5 dark:border-zinc-800">
                    <p className="font-semibold">Topic-wise Prep Priorities</p>
                    <div className="grid gap-1.5 sm:grid-cols-2">
                      {ragResult.topic_guidance.map((tg) => (
                        <div key={tg.topic} className="rounded border border-zinc-200 bg-zinc-50 p-2 dark:border-zinc-800 dark:bg-zinc-900/50">
                          <p className="font-semibold">{tg.topic} <span className="font-normal text-zinc-500">({tg.mentions}×)</span></p>
                          <p className="text-[11px] text-zinc-600 dark:text-zinc-400">{tg.advice}</p>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </Card>
              <Card className="p-4 space-y-2.5 text-xs">
                <h4 className="font-semibold">Cited Sources ({ragResult.sources.length})</h4>
                {ragResult.sources.map((s) => (
                  <div key={s.id} className="rounded border border-zinc-200 p-2 space-y-0.5 dark:border-zinc-800">
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-medium">{s.company_name}</span>
                      {s.is_demo && <Badge tone="amber">DEMO</Badge>}
                    </div>
                    <p className="text-[11px] text-zinc-500">{s.role_title} · {s.difficulty} · {s.outcome}</p>
                  </div>
                ))}
              </Card>
            </div>
          )}
        </div>
      )}

      {subTab === "submit" && (
        <div className="space-y-4">
          <Card className="p-4 sm:p-5">
            <form onSubmit={handleSubmitExp} className="space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-semibold">Submit Anonymized Placement Experience</h4>
                <Badge tone="emerald"><ShieldCheck className="h-3 w-3" /> PII auto-redacted</Badge>
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                <input required className={inputCls} placeholder="Company name" value={draft.company_name} onChange={(e) => setDraft({ ...draft, company_name: e.target.value })} />
                <input required className={inputCls} placeholder="Role title (e.g. SDE Intern)" value={draft.role_title} onChange={(e) => setDraft({ ...draft, role_title: e.target.value })} />
                <input className={inputCls} placeholder="Department (e.g. CSE, ECE)" value={draft.department} onChange={(e) => setDraft({ ...draft, department: e.target.value })} />
                <input className={inputCls} type="number" min={2015} max={2035} placeholder="Batch year" value={draft.batch_year} onChange={(e) => setDraft({ ...draft, batch_year: e.target.value })} />
                <select className={inputCls} value={draft.difficulty} onChange={(e) => setDraft({ ...draft, difficulty: e.target.value })}>
                  <option value="easy">Difficulty: Easy</option>
                  <option value="medium">Difficulty: Medium</option>
                  <option value="hard">Difficulty: Hard</option>
                </select>
                <select className={inputCls} value={draft.outcome} onChange={(e) => setDraft({ ...draft, outcome: e.target.value })}>
                  <option value="selected">Outcome: Selected</option>
                  <option value="rejected">Outcome: Rejected</option>
                  <option value="pending">Outcome: Pending</option>
                  <option value="withdrew">Outcome: Withdrew</option>
                </select>
                <input className={inputCls} placeholder="Topics (comma-separated: DSA, SQL, OS)" value={draft.topics} onChange={(e) => setDraft({ ...draft, topics: e.target.value })} />
                <input className={`${inputCls} sm:col-span-2`} placeholder="Technologies (comma-separated: python, react, docker)" value={draft.technologies} onChange={(e) => setDraft({ ...draft, technologies: e.target.value })} />
              </div>
              <div className="space-y-2 rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
                <div className="flex items-center justify-between">
                  <p className="font-semibold">Structured Interview Rounds</p>
                  <button
                    type="button"
                    onClick={() => setRoundsDraft((prev) => [...prev, { round_name: `Round ${prev.length + 1}`, round_type: "Technical", summary: "" }])}
                    className="rounded border border-zinc-300 px-2 py-0.5 text-[10px] hover:bg-zinc-100 dark:border-zinc-700"
                  >
                    + Add Round
                  </button>
                </div>
                {roundsDraft.map((rd, idx) => (
                  <div key={idx} className="grid gap-2 sm:grid-cols-4">
                    <input className={inputCls} value={rd.round_name} onChange={(e) => setRoundsDraft((p) => p.map((x, i) => (i === idx ? { ...x, round_name: e.target.value } : x)))} placeholder="Round name" />
                    <select className={inputCls} value={rd.round_type} onChange={(e) => setRoundsDraft((p) => p.map((x, i) => (i === idx ? { ...x, round_type: e.target.value } : x)))}>
                      {["Online Assessment", "Coding", "Technical", "System Design", "Managerial", "HR"].map((rt) => <option key={rt} value={rt}>{rt}</option>)}
                    </select>
                    <input className={`${inputCls} sm:col-span-2`} value={rd.summary} onChange={(e) => setRoundsDraft((p) => p.map((x, i) => (i === idx ? { ...x, summary: e.target.value } : x)))} placeholder="Topics & format covered in this round…" />
                  </div>
                ))}
              </div>
              <textarea rows={3} className={inputCls} placeholder="Technical questions asked (one question per line)…" value={draft.technical_questions} onChange={(e) => setDraft({ ...draft, technical_questions: e.target.value })} />
              <textarea rows={2} className={inputCls} placeholder="HR / Behavioral questions (one per line)…" value={draft.hr_questions} onChange={(e) => setDraft({ ...draft, hr_questions: e.target.value })} />
              <textarea rows={2} className={inputCls} placeholder="Preparation tips for junior students…" value={draft.prep_tips} onChange={(e) => setDraft({ ...draft, prep_tips: e.target.value })} />
              <textarea rows={2} className={inputCls} placeholder="Overall interview experience…" value={draft.overall_experience} onChange={(e) => setDraft({ ...draft, overall_experience: e.target.value })} />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <label className="inline-flex items-center gap-2 text-[11px] text-zinc-600 dark:text-zinc-400">
                  <input type="checkbox" checked={draft.is_anonymous} onChange={(e) => setDraft({ ...draft, is_anonymous: e.target.checked })} />
                  Keep strictly anonymous (author ID is never shown to students; emails/phones/names auto-scrubbed).
                </label>
                <button type="submit" disabled={submitting} className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-4 py-1.5 font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900">
                  <Plus className="h-3.5 w-3.5" /> {submitting ? "Submitting…" : "Submit Feedback"}
                </button>
              </div>
            </form>
          </Card>

          {myItems.length > 0 && (
            <Card className="p-4 space-y-2 text-xs">
              <h4 className="font-semibold">My Submissions</h4>
              <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {myItems.map((m) => (
                  <li key={m.id} className="flex items-center justify-between py-2">
                    <span>{m.company_name} — {m.role_title}</span>
                    <Badge tone={m.status === "verified" ? "emerald" : m.status === "rejected" ? "rose" : "amber"}>{m.status}</Badge>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}

      {subTab === "staff" && isStaff && (
        <div className="space-y-4">
          {report && (
            <div className="grid gap-4 lg:grid-cols-2">
              <Card className="p-4 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <h4 className="font-semibold">Company-wise Collection Report ({report.total} total)</h4>
                  <button type="button" onClick={() => void api.staffExportExperiencesCsv().catch((e) => pushToast("error", "Export Failed", e.message))} className="inline-flex items-center gap-1 rounded border border-zinc-300 px-2 py-1 text-[11px] hover:bg-zinc-100 dark:border-zinc-700">
                    <Download className="h-3 w-3" /> Export CSV
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-[11px]">
                    <thead className="border-b border-zinc-200 text-zinc-500 dark:border-zinc-800">
                      <tr><th className="py-1.5">Company</th><th>Entries</th><th>Verified</th><th>Sel. Rate</th><th>Difficulty</th></tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                      {report.by_company.map((c) => (
                        <tr key={c.company}><td className="py-1.5 font-medium">{c.company}</td><td>{c.total}</td><td>{c.verified}</td><td>{c.selection_rate_pct}%</td><td>{c.modal_difficulty}</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
              <Card className="p-4 space-y-2 text-xs">
                <h4 className="font-semibold">Role-wise Report &amp; Top Topics</h4>
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-[11px]">
                    <thead className="border-b border-zinc-200 text-zinc-500 dark:border-zinc-800">
                      <tr><th className="py-1.5">Role</th><th>Entries</th><th>Selected</th><th>Rate</th></tr>
                    </thead>
                    <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                      {report.by_role.map((r) => (
                        <tr key={r.role}><td className="py-1.5 font-medium">{r.role}</td><td>{r.total}</td><td>{r.selected}</td><td>{r.selection_rate_pct}%</td></tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {report.top_topics.length > 0 && (
                  <div className="flex flex-wrap gap-1 pt-2 border-t border-zinc-200 dark:border-zinc-800">
                    {report.top_topics.slice(0, 10).map((t) => <Badge key={t.name} tone="slate">{t.name}: {t.count}</Badge>)}
                  </div>
                )}
              </Card>
              <Card className="p-4 space-y-2 text-xs lg:col-span-2">
                <h4 className="font-semibold">Top Technologies Asked</h4>
                <div className="h-52 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={report.top_technologies.slice(0, 8)} layout="vertical" margin={{ left: 20 }}>
                      <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} />
                      <XAxis type="number" allowDecimals={false} fontSize={11} />
                      <YAxis type="category" dataKey="name" width={90} fontSize={11} />
                      <Tooltip />
                      <Bar dataKey="count" fill="#18181b" radius={[0, 4, 4, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Card>
            </div>
          )}

          <Card className="p-4 space-y-2 text-xs">
            <h4 className="font-semibold">Moderation Queue</h4>
            {staffItems.map((s) => (
              <div key={s.id} className="flex flex-wrap items-center justify-between gap-2 rounded border border-zinc-200 p-2.5 dark:border-zinc-800">
                <div>
                  <span className="font-medium">{s.company_name} — {s.role_title}</span>{" "}
                  {s.is_demo && <Badge tone="amber">DEMO</Badge>}{" "}
                  <Badge tone={s.status === "verified" ? "emerald" : s.status === "rejected" ? "rose" : "amber"}>{s.status}</Badge>
                  <p className="text-[11px] text-zinc-500">{s.department} · {s.technical_questions.length} tech Qs · {s.hr_questions.length} HR Qs</p>
                </div>
                <div className="flex gap-1.5">
                  <button type="button" onClick={() => void api.staffUpdateExperienceStatus(s.id, "verified").then(loadStaff)} className="inline-flex items-center gap-1 rounded border border-emerald-300 px-2 py-1 text-[11px] text-emerald-700 hover:bg-emerald-50">
                    <CheckCircle2 className="h-3 w-3" /> Verify
                  </button>
                  <button type="button" onClick={() => void api.staffUpdateExperienceStatus(s.id, "rejected").then(loadStaff)} className="inline-flex items-center gap-1 rounded border border-rose-300 px-2 py-1 text-[11px] text-rose-700 hover:bg-rose-50">
                    <XCircle className="h-3 w-3" /> Reject
                  </button>
                </div>
              </div>
            ))}
          </Card>
        </div>
      )}

      {practiceQ && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <Card className="w-full max-w-lg p-5 space-y-3 text-xs">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h4 className="text-sm font-semibold">Interactive Q&amp;A Practice</h4>
                <p className="text-[11px] text-zinc-500">{practiceQ.company} · {practiceQ.role} · {practiceQ.difficulty}</p>
              </div>
              <button type="button" onClick={() => setPracticeQ(null)} className="rounded border border-zinc-300 px-2 py-0.5 text-[11px] dark:border-zinc-700">Close</button>
            </div>
            <p className="rounded bg-zinc-50 p-2.5 font-medium dark:bg-zinc-900">{practiceQ.question}</p>
            <textarea rows={4} className={inputCls} value={practiceAns} onChange={(e) => setPracticeAns(e.target.value)} placeholder="Type your practice answer (cover concept, steps, trade-offs, and example)…" />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                disabled={practiceBusy || practiceAns.trim().length < 3}
                onClick={() => {
                  setPracticeBusy(true);
                  void api.practiceExperienceAnswer({ ...practiceQ, answer_text: practiceAns })
                    .then((res) => setPracticeEval(res))
                    .catch((e) => pushToast("error", "Eval Failed", e instanceof Error ? e.message : "Failed."))
                    .finally(() => setPracticeBusy(false));
                }}
                className="rounded-lg bg-zinc-900 px-3.5 py-1.5 font-medium text-white disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
              >
                {practiceBusy ? "Scoring…" : "Score My Answer"}
              </button>
            </div>
            {practiceEval && (
              <div className="space-y-2 rounded-lg border border-emerald-200 bg-emerald-50/40 p-3 dark:border-emerald-900/50 dark:bg-emerald-950/20">
                <p className="font-semibold">BARS Rubric Score: {practiceEval.score}/100</p>
                <p className="text-zinc-700 dark:text-zinc-300">{practiceEval.feedback_text}</p>
                <div className="grid grid-cols-2 gap-1.5 text-[10px]">
                  {Object.entries(practiceEval.bars_evidence).map(([k, b]) => (
                    <div key={k} className="rounded bg-white/80 p-1.5 dark:bg-zinc-950/50">
                      <strong>{k.replace("_", " ")}:</strong> L{b.level} ({b.label})
                    </div>
                  ))}
                </div>
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
