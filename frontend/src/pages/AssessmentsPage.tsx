import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  ClipboardCheck,
  Clock,
  Code2,
  ExternalLink,
  Plus,
  Send,
  Sparkles,
  Trash2,
} from "lucide-react";
import { api } from "../api/client";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../components/Toast";
import { isSafeHttpsUrl } from "../lib/supabase";
import { Badge, Card, EmptyState, ErrorState, LoadingState } from "../components/UiPrimitives";

type MyAssignment = Awaited<ReturnType<typeof api.listMyAssessments>>["assignments"][number];
type TakeData = Awaited<ReturnType<typeof api.takeAssessment>>;
type HrAssessment = Awaited<ReturnType<typeof api.hrListAssessments>>["assessments"][number];
type HrSubmissionsData = Awaited<ReturnType<typeof api.hrListSubmissions>>;

interface DraftQuestion {
  kind: "mcq" | "coding" | "short_answer";
  prompt: string;
  options: string[];
  correct_option_index: number;
  starter_code: string;
  language: "python" | "javascript" | "cpp" | "java" | "sql" | "text";
  external_url: string;
  rubric: string;
  points: number;
}

const STARTER_TEMPLATE: { title: string; description: string; duration_minutes: number; pass_score: number; questions: DraftQuestion[] } = {
  title: "DSA & SQL Screening",
  description: "2 auto-graded MCQs + 1 coding prompt to evaluate algorithmic thinking and SQL fundamentals.",
  duration_minutes: 30,
  pass_score: 60,
  questions: [
    {
      kind: "mcq",
      prompt: "What is the worst-case time complexity of binary search on a sorted array of n elements?",
      options: ["O(1)", "O(log n)", "O(n)", "O(n log n)"],
      correct_option_index: 1,
      starter_code: "",
      language: "text",
      external_url: "",
      rubric: "",
      points: 25,
    },
    {
      kind: "mcq",
      prompt: "Which SQL clause filters grouped rows AFTER aggregation?",
      options: ["WHERE", "HAVING", "ORDER BY", "DISTINCT"],
      correct_option_index: 1,
      starter_code: "",
      language: "sql",
      external_url: "",
      rubric: "",
      points: 25,
    },
    {
      kind: "coding",
      prompt: "Return the indices of the two numbers in nums that add up to target. Explain time and space complexity in a brief comment.",
      options: [],
      correct_option_index: 0,
      starter_code: "def two_sum(nums: list[int], target: int) -> list[int]:\n    # Write your solution below\n    pass\n",
      language: "python",
      external_url: "https://leetcode.com/problems/two-sum/",
      rubric: "Hash map O(n) solution with clear edge-case handling and complexity comment.",
      points: 50,
    },
  ],
};

function makeEmptyQuestion(kind: DraftQuestion["kind"] = "mcq"): DraftQuestion {
  return {
    kind,
    prompt: "",
    options: kind === "mcq" ? ["Option A", "Option B", "Option C", "Option D"] : [],
    correct_option_index: 0,
    starter_code: "",
    language: kind === "coding" ? "python" : "text",
    external_url: "",
    rubric: "",
    points: kind === "mcq" ? 20 : 40,
  };
}

function formatTimer(secondsLeft: number): string {
  const safe = Math.max(0, secondsLeft);
  const m = Math.floor(safe / 60);
  const s = safe % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function AssessmentsPage() {
  const { profile } = useAuth();
  const { pushToast } = useToast();
  const isVerifiedHr = profile?.role === "admin" || (profile?.role === "hr" && profile?.hr_status === "verified");
  const [subTab, setSubTab] = useState<"take" | "manage">(isVerifiedHr ? "manage" : "take");

  // Student state
  const [assignments, setAssignments] = useState<MyAssignment[]>([]);
  const [activeTest, setActiveTest] = useState<TakeData | null>(null);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // HR state
  const [hrAssessments, setHrAssessments] = useState<HrAssessment[]>([]);
  const [selectedAsmId, setSelectedAsmId] = useState("");
  const [subData, setSubData] = useState<HrSubmissionsData | null>(null);
  const [gradeDrafts, setGradeDrafts] = useState<Record<string, { manual_score: string; hr_feedback: string }>>({});
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [durationMinutes, setDurationMinutes] = useState(30);
  const [passScore, setPassScore] = useState(60);
  const [questions, setQuestions] = useState<DraftQuestion[]>([makeEmptyQuestion("mcq")]);
  const [creating, setCreating] = useState(false);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadStudent = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.listMyAssessments();
      setAssignments(res.assignments);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load assessments.");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadHr = useCallback(async () => {
    if (!isVerifiedHr) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.hrListAssessments();
      setHrAssessments(res.assessments);
      const nextId = selectedAsmId && res.assessments.some((a) => a.id === selectedAsmId)
        ? selectedAsmId
        : res.assessments[0]?.id || "";
      setSelectedAsmId(nextId);
      if (nextId) {
        const sRes = await api.hrListSubmissions(nextId);
        setSubData(sRes);
      } else {
        setSubData(null);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load HR assessments.");
    } finally {
      setLoading(false);
    }
  }, [isVerifiedHr, selectedAsmId]);

  useEffect(() => {
    if (subTab === "take") void loadStudent();
    else void loadHr();
  }, [subTab, loadStudent, loadHr]);

  useEffect(() => {
    if (!activeTest || secondsLeft === null || secondsLeft <= 0) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => (prev === null ? null : Math.max(0, prev - 1)));
    }, 1000);
    return () => window.clearInterval(id);
  }, [activeTest, secondsLeft]);

  const startTest = async (assessmentId: string) => {
    try {
      const data = await api.takeAssessment(assessmentId);
      const init: Record<string, string> = {};
      for (const q of data.questions) {
        if (q.kind === "coding" && q.starter_code) init[q.id] = q.starter_code;
      }
      setAnswers(init);
      setActiveTest(data);
      setSecondsLeft(data.assessment.duration_minutes * 60);
    } catch (e) {
      pushToast("error", "Cannot Open Test", e instanceof Error ? e.message : "Assessment unavailable.");
    }
  };

  const handleSubmitTest = async () => {
    if (!activeTest) return;
    setSubmitting(true);
    try {
      const res = await api.submitAssessment(activeTest.assessment.id, answers);
      pushToast(
        "success",
        "Assessment Submitted",
        res.submission.status === "graded"
          ? `Auto-graded score: ${res.submission.total_score}/100.`
          : `MCQs scored ${res.submission.auto_score}/100 so far. Coding/short answers await HR review.`
      );
      setActiveTest(null);
      setSecondsLeft(null);
      setAnswers({});
      await loadStudent();
    } catch (e) {
      pushToast("error", "Submit Failed", e instanceof Error ? e.message : "Could not submit assessment.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateAssessment = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const payload = {
        title: title.trim(),
        description: description.trim(),
        duration_minutes: durationMinutes,
        pass_score: passScore,
        status: "open" as const,
        questions: questions.map((q) => ({
          kind: q.kind,
          prompt: q.prompt.trim(),
          options: q.kind === "mcq" ? q.options.map((o) => o.trim()).filter(Boolean) : [],
          correct_option_index: q.kind === "mcq" ? q.correct_option_index : null,
          starter_code: q.kind === "coding" ? q.starter_code : "",
          language: q.language,
          external_url: q.external_url.trim(),
          rubric: q.rubric.trim(),
          points: q.points,
        })),
      };
      const res = await api.hrCreateAssessment(payload);
      pushToast("success", "Assessment Created", `"${res.assessment.title}" is live with ${res.question_count} questions.`);
      setTitle("");
      setDescription("");
      setQuestions([makeEmptyQuestion("mcq")]);
      setSelectedAsmId(res.assessment.id);
      await loadHr();
    } catch (err) {
      pushToast("error", "Create Failed", err instanceof Error ? err.message : "Could not create assessment.");
    } finally {
      setCreating(false);
    }
  };

  const maxManualPct = useMemo(() => {
    if (!subData || subData.questions.length === 0) return 100;
    const totalPts = subData.questions.reduce((s, q) => s + q.points, 0);
    const manualPts = subData.questions.filter((q) => q.kind !== "mcq").reduce((s, q) => s + q.points, 0);
    if (totalPts <= 0) return 100;
    return Math.round((100 * manualPts) / totalPts);
  }, [subData]);

  const inputCls =
    "w-full rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs text-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
            In-App Technical &amp; Coding Assessments
          </h3>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            MCQ answer keys stay hidden inside Postgres and auto-grade server-side via RLS-protected RPC. Coding answers are graded by verified HR.
          </p>
        </div>
        {isVerifiedHr && (
          <div className="inline-flex rounded-lg border border-zinc-200 bg-zinc-100/80 p-0.5 text-xs dark:border-zinc-800 dark:bg-zinc-900">
            <button
              type="button"
              onClick={() => { setActiveTest(null); setSubTab("manage"); }}
              className={`rounded-md px-3 py-1 font-medium ${subTab === "manage" ? "bg-white text-zinc-950 shadow-2xs dark:bg-zinc-800 dark:text-white" : "text-zinc-600 dark:text-zinc-400"}`}
            >
              HR Builder &amp; Grading
            </button>
            <button
              type="button"
              onClick={() => setSubTab("take")}
              className={`rounded-md px-3 py-1 font-medium ${subTab === "take" ? "bg-white text-zinc-950 shadow-2xs dark:bg-zinc-800 dark:text-white" : "text-zinc-600 dark:text-zinc-400"}`}
            >
              My Assigned Tests
            </button>
          </div>
        )}
      </div>

      {loading && <LoadingState label="Loading assessments…" />}
      {error && <ErrorState message={error} onRetry={() => void (subTab === "take" ? loadStudent() : loadHr())} />}

      {!loading && subTab === "take" && activeTest && (
        <Card className="p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 pb-3 dark:border-zinc-800">
            <div>
              <h4 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">{activeTest.assessment.title}</h4>
              {activeTest.assessment.description && (
                <p className="text-xs text-zinc-500 dark:text-zinc-400">{activeTest.assessment.description}</p>
              )}
            </div>
            <div className="flex items-center gap-2">
              {secondsLeft !== null && (
                <Badge tone={secondsLeft < 120 ? "rose" : "amber"}>
                  <Clock className="mr-1 inline h-3 w-3" />
                  {formatTimer(secondsLeft)}
                </Badge>
              )}
              <button
                type="button"
                onClick={() => { setActiveTest(null); setSecondsLeft(null); }}
                className="rounded-md border border-zinc-300 px-2.5 py-1 text-xs hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
              >
                Cancel
              </button>
            </div>
          </div>

          <div className="space-y-4">
            {activeTest.questions.map((q) => (
              <div key={q.id} className="rounded-lg border border-zinc-200 p-3.5 space-y-2.5 text-xs dark:border-zinc-800">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-semibold">Q{q.order_no}.</span>
                    <Badge tone="slate">{q.kind === "mcq" ? "MCQ" : q.kind === "coding" ? `Coding (${q.language})` : "Short Answer"}</Badge>
                    <span className="text-[11px] text-zinc-500">{q.points} pts</span>
                  </div>
                  {isSafeHttpsUrl(q.external_url) && (
                    <a
                      href={q.external_url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-700 underline dark:text-amber-400"
                    >
                      Open Problem Link <ExternalLink className="h-3 w-3" />
                    </a>
                  )}
                </div>
                <p className="whitespace-pre-wrap text-zinc-800 dark:text-zinc-200">{q.prompt}</p>

                {q.kind === "mcq" && (
                  <div className="space-y-1.5">
                    {q.options_json.map((opt, idx) => (
                      <label
                        key={`${q.id}-${idx}`}
                        className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-2 ${
                          answers[q.id] === String(idx)
                            ? "border-zinc-900 bg-zinc-100 dark:border-zinc-200 dark:bg-zinc-800"
                            : "border-zinc-200 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-900"
                        }`}
                      >
                        <input
                          type="radio"
                          name={`q-${q.id}`}
                          value={String(idx)}
                          checked={answers[q.id] === String(idx)}
                          onChange={() => setAnswers((prev) => ({ ...prev, [q.id]: String(idx) }))}
                        />
                        <span>{opt}</span>
                      </label>
                    ))}
                  </div>
                )}

                {q.kind === "coding" && (
                  <textarea
                    rows={8}
                    spellCheck={false}
                    className={`${inputCls} font-mono text-[11px] leading-relaxed`}
                    value={answers[q.id] ?? ""}
                    onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                    placeholder="Write your code solution here…"
                    aria-label={`Code solution for question ${q.order_no}`}
                  />
                )}

                {q.kind === "short_answer" && (
                  <textarea
                    rows={4}
                    className={inputCls}
                    value={answers[q.id] ?? ""}
                    onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                    placeholder="Type your response…"
                    aria-label={`Answer for question ${q.order_no}`}
                  />
                )}
              </div>
            ))}
          </div>

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              disabled={submitting}
              onClick={() => void handleSubmitTest()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
            >
              <Send className="h-3.5 w-3.5" />
              {submitting ? "Submitting…" : "Submit Assessment"}
            </button>
          </div>
        </Card>
      )}

      {!loading && subTab === "take" && !activeTest && (
        assignments.length === 0 ? (
          <EmptyState
            title="No assessments assigned yet"
            description="When verified HR assigns a technical screening or coding test to your application, it will appear here."
          />
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {assignments.map((a) => {
              const asm = a.assessments;
              const sub = a.submission;
              return (
                <Card key={a.id} className="p-4 space-y-2.5 text-xs">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h4 className="font-semibold text-zinc-950 dark:text-zinc-50">{asm.title}</h4>
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        {asm.duration_minutes} min · Pass mark {asm.pass_score}/100
                      </p>
                    </div>
                    <Badge tone={sub?.status === "graded" ? "emerald" : sub ? "amber" : "slate"}>
                      {sub ? (sub.status === "graded" ? `Graded: ${sub.total_score}/100` : "Awaiting HR review") : asm.status}
                    </Badge>
                  </div>
                  {asm.description && <p className="text-zinc-600 dark:text-zinc-400">{asm.description}</p>}
                  {sub ? (
                    <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-2.5 space-y-1 text-[11px] dark:border-zinc-800 dark:bg-zinc-900/50">
                      <p>
                        Auto MCQ: <strong>{sub.auto_score}</strong>
                        {sub.manual_score !== null && <> · Manual review: <strong>{sub.manual_score}</strong></>}
                        {" "}· Total: <strong>{sub.total_score}/100</strong>
                      </p>
                      {sub.hr_feedback && <p className="text-zinc-600 dark:text-zinc-400">HR feedback: {sub.hr_feedback}</p>}
                    </div>
                  ) : (
                    <button
                      type="button"
                      disabled={asm.status !== "open"}
                      onClick={() => void startTest(a.assessment_id)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3 py-1.5 font-medium text-white hover:bg-zinc-800 disabled:opacity-40 dark:bg-zinc-100 dark:text-zinc-900"
                    >
                      <ClipboardCheck className="h-3.5 w-3.5" />
                      {asm.status === "open" ? "Start Test" : "Closed"}
                    </button>
                  )}
                </Card>
              );
            })}
          </div>
        )
      )}

      {!loading && subTab === "manage" && isVerifiedHr && (
        <div className="space-y-5">
          <Card className="p-4 sm:p-5">
            <form onSubmit={handleCreateAssessment} className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">Create Technical Assessment</h4>
                <button
                  type="button"
                  onClick={() => {
                    setTitle(STARTER_TEMPLATE.title);
                    setDescription(STARTER_TEMPLATE.description);
                    setDurationMinutes(STARTER_TEMPLATE.duration_minutes);
                    setPassScore(STARTER_TEMPLATE.pass_score);
                    setQuestions(STARTER_TEMPLATE.questions.map((q) => ({ ...q, options: [...q.options] })));
                  }}
                  className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 px-2.5 py-1 text-[11px] font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                >
                  <Sparkles className="h-3 w-3" /> Load DSA &amp; SQL Template
                </button>
              </div>

              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                <input required minLength={2} className={`${inputCls} lg:col-span-2`} placeholder="Assessment title (e.g. Backend Screening)" value={title} onChange={(e) => setTitle(e.target.value)} />
                <input type="number" min={5} max={180} className={inputCls} value={durationMinutes} onChange={(e) => setDurationMinutes(Number(e.target.value) || 30)} aria-label="Duration minutes" placeholder="Duration (min)" />
                <input type="number" min={0} max={100} className={inputCls} value={passScore} onChange={(e) => setPassScore(Number(e.target.value) || 60)} aria-label="Pass score" placeholder="Pass score" />
              </div>
              <textarea rows={2} className={inputCls} placeholder="Instructions for candidates…" value={description} onChange={(e) => setDescription(e.target.value)} />

              <div className="space-y-3">
                {questions.map((q, idx) => (
                  <div key={idx} className="rounded-lg border border-zinc-200 p-3 space-y-2 text-xs dark:border-zinc-800">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-semibold">Q{idx + 1}</span>
                      <select
                        className="rounded-md border border-zinc-300 bg-white px-2 py-1 text-[11px] dark:border-zinc-700 dark:bg-zinc-950"
                        value={q.kind}
                        onChange={(e) => {
                          const nextKind = e.target.value as DraftQuestion["kind"];
                          setQuestions((prev) => prev.map((it, i) => (i === idx ? makeEmptyQuestion(nextKind) : it)));
                        }}
                      >
                        <option value="mcq">MCQ (auto-graded)</option>
                        <option value="coding">Coding prompt</option>
                        <option value="short_answer">Short answer</option>
                      </select>
                      <select
                        className="rounded-md border border-zinc-300 bg-white px-2 py-1 text-[11px] dark:border-zinc-700 dark:bg-zinc-950"
                        value={q.language}
                        onChange={(e) => setQuestions((prev) => prev.map((it, i) => (i === idx ? { ...it, language: e.target.value as DraftQuestion["language"] } : it)))}
                      >
                        {(["python", "javascript", "cpp", "java", "sql", "text"] as const).map((lang) => <option key={lang} value={lang}>{lang}</option>)}
                      </select>
                      <input
                        type="number"
                        min={1}
                        max={100}
                        className="w-20 rounded-md border border-zinc-300 bg-white px-2 py-1 text-[11px] dark:border-zinc-700 dark:bg-zinc-950"
                        value={q.points}
                        aria-label={`Points for question ${idx + 1}`}
                        onChange={(e) => setQuestions((prev) => prev.map((it, i) => (i === idx ? { ...it, points: Number(e.target.value) || 10 } : it)))}
                      />
                      <span className="text-[11px] text-zinc-500">pts</span>
                      {questions.length > 1 && (
                        <button
                          type="button"
                          onClick={() => setQuestions((prev) => prev.filter((_, i) => i !== idx))}
                          className="ml-auto text-zinc-400 hover:text-rose-600"
                          aria-label={`Remove question ${idx + 1}`}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                    <textarea required minLength={5} rows={2} className={inputCls} placeholder="Question prompt…" value={q.prompt} onChange={(e) => setQuestions((prev) => prev.map((it, i) => (i === idx ? { ...it, prompt: e.target.value } : it)))} />

                    {q.kind === "mcq" && (
                      <div className="grid gap-1.5 sm:grid-cols-2">
                        {q.options.map((opt, oIdx) => (
                          <label key={oIdx} className="flex items-center gap-1.5">
                            <input
                              type="radio"
                              name={`correct-${idx}`}
                              checked={q.correct_option_index === oIdx}
                              onChange={() => setQuestions((prev) => prev.map((it, i) => (i === idx ? { ...it, correct_option_index: oIdx } : it)))}
                            />
                            <input
                              className={inputCls}
                              value={opt}
                              onChange={(e) => setQuestions((prev) => prev.map((it, i) => (i === idx ? { ...it, options: it.options.map((o, j) => (j === oIdx ? e.target.value : o)) } : it)))}
                              placeholder={`Option ${oIdx + 1}`}
                            />
                          </label>
                        ))}
                      </div>
                    )}

                    {q.kind === "coding" && (
                      <>
                        <input className={inputCls} placeholder="Optional LeetCode problem link (https://leetcode.com/problems/…)" value={q.external_url} onChange={(e) => setQuestions((prev) => prev.map((it, i) => (i === idx ? { ...it, external_url: e.target.value } : it)))} />
                        <textarea rows={3} className={`${inputCls} font-mono text-[11px]`} placeholder="Starter code…" value={q.starter_code} onChange={(e) => setQuestions((prev) => prev.map((it, i) => (i === idx ? { ...it, starter_code: e.target.value } : it)))} />
                      </>
                    )}
                    {q.kind !== "mcq" && (
                      <input className={inputCls} placeholder="Private grading rubric (never shown to students)…" value={q.rubric} onChange={(e) => setQuestions((prev) => prev.map((it, i) => (i === idx ? { ...it, rubric: e.target.value } : it)))} />
                    )}
                  </div>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => setQuestions((p) => [...p, makeEmptyQuestion("mcq")])} className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 px-2.5 py-1.5 text-xs hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">
                    <Plus className="h-3.5 w-3.5" /> Add MCQ
                  </button>
                  <button type="button" onClick={() => setQuestions((p) => [...p, makeEmptyQuestion("coding")])} className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 px-2.5 py-1.5 text-xs hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">
                    <Code2 className="h-3.5 w-3.5" /> Add Coding
                  </button>
                </div>
                <button type="submit" disabled={creating} className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900">
                  <CheckCircle2 className="h-3.5 w-3.5" /> {creating ? "Publishing…" : "Publish Assessment"}
                </button>
              </div>
            </form>
          </Card>

          <Card className="p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">Submissions &amp; Grading</h4>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Select assessment"
                  className="rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                  value={selectedAsmId}
                  onChange={(e) => setSelectedAsmId(e.target.value)}
                >
                  {hrAssessments.map((a) => <option key={a.id} value={a.id}>{a.title} ({a.status})</option>)}
                </select>
                {selectedAsmId && (
                  <select
                    aria-label="Assessment status"
                    className="rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                    value={hrAssessments.find((a) => a.id === selectedAsmId)?.status || "open"}
                    onChange={(e) => {
                      const next = e.target.value as "draft" | "open" | "closed";
                      void api.hrUpdateAssessmentStatus(selectedAsmId, next)
                        .then(() => { pushToast("success", "Status Updated", `Assessment set to ${next}.`); return loadHr(); })
                        .catch((err) => pushToast("error", "Update Failed", err instanceof Error ? err.message : "Failed."));
                    }}
                  >
                    <option value="open">Status: open</option>
                    <option value="draft">Status: draft</option>
                    <option value="closed">Status: closed</option>
                  </select>
                )}
              </div>
            </div>

            {!hrAssessments.length ? (
              <EmptyState title="No assessments created yet" description="Create an assessment above (or load the DSA & SQL template), then assign it to applicants from Jobs & HR." />
            ) : !subData || subData.submissions.length === 0 ? (
              <EmptyState
                title="No submissions yet"
                description={`Assigned to ${subData?.assignments.length ?? 0} candidate(s). Assign candidates from Jobs & HR → View Profile.`}
              />
            ) : (
              <div className="space-y-3 text-xs">
                {subData.submissions.map((sub) => {
                  const draft = gradeDrafts[sub.id] ?? { manual_score: String(sub.manual_score ?? 0), hr_feedback: sub.hr_feedback || "" };
                  return (
                    <div key={sub.id} className="rounded-lg border border-zinc-200 p-3 space-y-2.5 dark:border-zinc-800">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-mono text-[11px] text-zinc-500">Candidate {sub.student_id.slice(0, 8)}</span>
                        <div className="flex items-center gap-2">
                          <Badge tone="slate">Auto MCQ: {sub.auto_score}</Badge>
                          <Badge tone={sub.status === "graded" ? "emerald" : "amber"}>Total: {sub.total_score}/100 ({sub.status})</Badge>
                        </div>
                      </div>
                      <div className="space-y-2">
                        {subData.questions.map((q) => (
                          <div key={q.id} className="rounded bg-zinc-50 p-2 text-[11px] space-y-1 dark:bg-zinc-900">
                            <p className="font-medium">Q{q.order_no} ({q.kind}, {q.points} pts): {q.prompt}</p>
                            {q.kind === "mcq" ? (
                              <p className="text-zinc-600 dark:text-zinc-400">
                                Answer: {q.options_json[Number(sub.answers_json[q.id])] ?? "Unanswered"}{" "}
                                (Key: {q.correct_option_index != null ? q.options_json[q.correct_option_index] : "—"})
                              </p>
                            ) : (
                              <>
                                <pre className="overflow-x-auto whitespace-pre-wrap rounded border border-zinc-200 bg-white p-2 font-mono text-[11px] dark:border-zinc-800 dark:bg-zinc-950">
                                  {sub.answers_json[q.id] || "(No answer submitted)"}
                                </pre>
                                {q.rubric && <p className="text-zinc-500">Rubric: {q.rubric}</p>}
                              </>
                            )}
                          </div>
                        ))}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        <label className="flex items-center gap-1.5">
                          <span className="text-[11px] text-zinc-500">Manual score (0–{maxManualPct}):</span>
                          <input
                            type="number"
                            min={0}
                            max={100}
                            className="w-20 rounded-md border border-zinc-300 bg-white px-2 py-1 text-[11px] dark:border-zinc-700 dark:bg-zinc-950"
                            value={draft.manual_score}
                            onChange={(e) => setGradeDrafts((prev) => ({ ...prev, [sub.id]: { ...draft, manual_score: e.target.value } }))}
                          />
                        </label>
                        <input
                          className={`${inputCls} flex-1 min-w-[180px]`}
                          placeholder="Feedback for candidate…"
                          value={draft.hr_feedback}
                          onChange={(e) => setGradeDrafts((prev) => ({ ...prev, [sub.id]: { ...draft, hr_feedback: e.target.value } }))}
                        />
                        <button
                          type="button"
                          onClick={() => {
                            const ms = Math.max(0, Math.min(100, Number(draft.manual_score) || 0));
                            void api.hrGradeSubmission(sub.id, ms, draft.hr_feedback)
                              .then(() => { pushToast("success", "Grade Saved", "Candidate notified with score and feedback."); return loadHr(); })
                              .catch((err) => pushToast("error", "Grade Failed", err instanceof Error ? err.message : "Failed."));
                          }}
                          className="rounded-md bg-zinc-900 px-3 py-1.5 text-[11px] font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900"
                        >
                          Save Grade
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
