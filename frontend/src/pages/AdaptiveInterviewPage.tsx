import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  Award,
  Camera,
  CheckCircle2,
  Clock,
  Download,
  Mic,
  MicOff,
  Plus,
  Printer,
  Send,
  ShieldAlert,
  Sparkles,
  Volume2,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { api } from "../api/client";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../components/Toast";
import { Badge, Card, EmptyState, ErrorState, LoadingState } from "../components/UiPrimitives";

type ConfigRow = Awaited<ReturnType<typeof api.listAiInterviewConfigs>>["configs"][number];
type MySessionRow = Awaited<ReturnType<typeof api.listMyAiSessions>>["sessions"][number];
type SessionDetail = Awaited<ReturnType<typeof api.getAiSession>>;
type CohortData = Awaited<ReturnType<typeof api.staffCohortAnalytics>>;

const STAFF_ROLES = new Set(["professor", "trainer", "coordinator", "placement_officer", "principal", "admin"]);

const COMP_LABELS: Record<string, string> = {
  technical_depth: "Technical Depth",
  domain_accuracy: "Domain Accuracy",
  problem_solving: "Problem-Solving",
  communication: "Communication",
  structure: "Structure",
};

interface SpeechRecLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

function formatMMSS(sec: number): string {
  const s = Math.max(0, sec);
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
}

export function AdaptiveInterviewPage() {
  const { profile, serverFlags } = useAuth();
  const { pushToast } = useToast();
  const isStaff = Boolean(profile?.role && STAFF_ROLES.has(profile.role));
  const [subTab, setSubTab] = useState<"practice" | "report" | "staff">("practice");

  const [configs, setConfigs] = useState<ConfigRow[]>([]);
  const [mySessions, setMySessions] = useState<MySessionRow[]>([]);
  const [dept, setDept] = useState("CSE");
  const [mode, setMode] = useState<"mixed" | "text" | "voice">("mixed");
  const [identityAck, setIdentityAck] = useState(false);
  const [camActive, setCamActive] = useState(false);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  // Active interview state
  const [activeSessId, setActiveSessId] = useState<string | null>(null);
  const [activeCfg, setActiveCfg] = useState<{ id: string; company_name: string; role_title: string; duration_minutes: number; question_count: number; shortlist_cutoff: number } | null>(null);
  const [currentTurn, setCurrentTurn] = useState<{ id: string; turn_no: number; is_followup: boolean; difficulty: string; topic: string; question_text: string } | null>(null);
  const [theta, setTheta] = useState(0);
  const [integrityScore, setIntegrityScore] = useState(100);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [answer, setAnswer] = useState("");
  const [sourceUsed, setSourceUsed] = useState<"text" | "voice">("text");
  const [includeAi, setIncludeAi] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(false);
  const [lastFeedback, setLastFeedback] = useState<Awaited<ReturnType<typeof api.submitAiAnswer>>["evaluated_turn"] | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [listening, setListening] = useState(false);
  const recRef = useRef<SpeechRecLike | null>(null);

  // Report state
  const [reportData, setReportData] = useState<SessionDetail | null>(null);

  // Staff console state
  const [selectedCfgId, setSelectedCfgId] = useState("");
  const [cohort, setCohort] = useState<CohortData | null>(null);
  const [cutoffDraft, setCutoffDraft] = useState(70);
  const [cfgDraft, setCfgDraft] = useState({
    company_name: "",
    role_title: "",
    company_profile: "",
    job_description: "",
    required_skills: "",
    knowledge_areas: "",
    target_department: "",
    duration_minutes: 30,
    question_count: 8,
    shortlist_cutoff: 70,
  });

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadPractice = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [cRes, sRes] = await Promise.all([api.listAiInterviewConfigs(), api.listMyAiSessions()]);
      setConfigs(cRes.configs);
      setMySessions(sRes.sessions);
      if (!selectedCfgId && cRes.configs[0]) {
        setSelectedCfgId(cRes.configs[0].id);
        setCutoffDraft(cRes.configs[0].shortlist_cutoff);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load AI interview configs.");
    } finally {
      setLoading(false);
    }
  }, [selectedCfgId]);

  const loadCohort = useCallback(async (cfgId: string, cutoff?: number) => {
    if (!isStaff || !cfgId) return;
    try {
      const res = await api.staffCohortAnalytics(cfgId, cutoff);
      setCohort(res);
    } catch (e) {
      pushToast("error", "Analytics Failed", e instanceof Error ? e.message : "Could not load cohort analytics.");
    }
  }, [isStaff, pushToast]);

  useEffect(() => {
    void loadPractice();
  }, [loadPractice]);

  useEffect(() => {
    if (subTab === "staff" && selectedCfgId) void loadCohort(selectedCfgId);
  }, [subTab, selectedCfgId, loadCohort]);

  // Countdown timer
  useEffect(() => {
    if (!activeSessId || secondsLeft === null || secondsLeft <= 0) return;
    const id = window.setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          void api.finishAiSession(activeSessId).then(async () => {
            await openReport(activeSessId);
            setActiveSessId(null);
          });
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [activeSessId, secondsLeft]); // eslint-disable-line react-hooks/exhaustive-deps

  // Integrity monitoring while active
  useEffect(() => {
    if (!activeSessId) return;
    const reportEvt = (evt: "tab_switch" | "window_blur" | "paste" | "fullscreen_exit") => {
      void api.logAiIntegrityEvent(activeSessId, evt)
        .then((res) => setIntegrityScore(res.integrity_score))
        .catch(() => undefined);
    };
    const onVis = () => { if (document.hidden) reportEvt("tab_switch"); };
    const onBlur = () => reportEvt("window_blur");
    const onPaste = () => reportEvt("paste");
    const onFs = () => { if (!document.fullscreenElement) reportEvt("fullscreen_exit"); };
    document.addEventListener("visibilitychange", onVis);
    window.addEventListener("blur", onBlur);
    document.addEventListener("paste", onPaste);
    document.addEventListener("fullscreenchange", onFs);
    return () => {
      document.removeEventListener("visibilitychange", onVis);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("paste", onPaste);
      document.removeEventListener("fullscreenchange", onFs);
    };
  }, [activeSessId]);

  // Clean up camera/mic on unmount
  useEffect(() => () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    recRef.current?.stop();
  }, []);

  const toggleWebcamCheck = async () => {
    if (camActive) {
      streamRef.current?.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
      setCamActive(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: false });
      streamRef.current = stream;
      if (videoRef.current) videoRef.current.srcObject = stream;
      setCamActive(true);
    } catch {
      pushToast("info", "Camera Unavailable", "Camera permission denied or unavailable; you can still proceed with acknowledgment.");
    }
  };

  const speakQuestion = (text: string) => {
    if (!("speechSynthesis" in window)) {
      pushToast("info", "TTS Unavailable", "Your browser does not support Speech Synthesis.");
      return;
    }
    window.speechSynthesis.cancel();
    const u = new SpeechSynthesisUtterance(text);
    u.rate = 0.98;
    window.speechSynthesis.speak(u);
  };

  const toggleMicDictation = () => {
    if (listening) {
      recRef.current?.stop();
      setListening(false);
      return;
    }
    const w = window as unknown as { SpeechRecognition?: new () => SpeechRecLike; webkitSpeechRecognition?: new () => SpeechRecLike };
    const Ctor = w.SpeechRecognition || w.webkitSpeechRecognition;
    if (!Ctor) {
      pushToast("info", "ASR Unavailable", "Live speech-to-text requires Chrome/Edge. Type your response directly.");
      return;
    }
    const rec = new Ctor();
    rec.continuous = true;
    rec.interimResults = false;
    rec.lang = "en-US";
    rec.onresult = (e) => {
      let chunk = "";
      for (let i = 0; i < e.results.length; i += 1) {
        chunk += `${e.results[i][0].transcript} `;
      }
      setAnswer(chunk.trim());
      setSourceUsed("voice");
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    recRef.current = rec;
    rec.start();
    setListening(true);
  };

  const openReport = async (sessionId: string) => {
    try {
      const detail = await api.getAiSession(sessionId);
      setReportData(detail);
      setSubTab("report");
    } catch (err) {
      pushToast("error", "Report Error", err instanceof Error ? err.message : "Could not load report.");
    }
  };

  const startSession = async (cfg: ConfigRow) => {
    try {
      const idHash = identityAck
        ? await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${profile?.id || "anon"}:${cfg.id}:${new Date().toDateString()}`)).then((b) =>
            Array.from(new Uint8Array(b)).map((x) => x.toString(16).padStart(2, "0")).join("").slice(0, 32)
          )
        : "";
      const res = await api.startAiInterview({
        config_id: cfg.id,
        department: dept,
        mode,
        identity_verified: identityAck,
        identity_hash: idHash,
      });
      setActiveSessId(res.session.id);
      setActiveCfg(res.config);
      setCurrentTurn(res.current_turn);
      setTheta(res.session.current_theta);
      setIntegrityScore(res.session.integrity_score);
      setSecondsLeft(res.config.duration_minutes * 60);
      setLastFeedback(null);
      setAnswer("");
      setSourceUsed("text");
    } catch (e) {
      pushToast("error", "Start Failed", e instanceof Error ? e.message : "Could not start interview.");
    }
  };

  const handleSubmitAnswer = async () => {
    if (!activeSessId || !currentTurn || !answer.trim()) return;
    setSubmitting(true);
    recRef.current?.stop();
    setListening(false);
    try {
      const res = await api.submitAiAnswer(activeSessId, {
        turn_id: currentTurn.id,
        answer_text: answer.trim(),
        transcript_source: sourceUsed,
        include_ai: includeAi,
      });
      setLastFeedback(res.evaluated_turn);
      setTheta(res.session.current_theta);
      setAnswer("");
      setSourceUsed("text");
      if (res.completed) {
        pushToast("success", "Interview Complete", "Infographic report generated!");
        const finishedId = activeSessId;
        setActiveSessId(null);
        setCurrentTurn(null);
        setSecondsLeft(null);
        await loadPractice();
        await openReport(finishedId);
      } else if (res.next_turn) {
        setCurrentTurn(res.next_turn);
        if (autoSpeak) speakQuestion(res.next_turn.question_text);
      }
    } catch (e) {
      pushToast("error", "Submit Failed", e instanceof Error ? e.message : "Could not score answer.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await api.staffCreateAiConfig({
        company_name: cfgDraft.company_name,
        role_title: cfgDraft.role_title,
        company_profile: cfgDraft.company_profile,
        job_description: cfgDraft.job_description,
        required_skills: cfgDraft.required_skills.split(",").map((s) => s.trim()).filter(Boolean),
        knowledge_areas: cfgDraft.knowledge_areas.split(",").map((s) => s.trim()).filter(Boolean),
        target_department: cfgDraft.target_department,
        duration_minutes: cfgDraft.duration_minutes,
        question_count: cfgDraft.question_count,
        shortlist_cutoff: cfgDraft.shortlist_cutoff,
        status: "active",
      });
      pushToast("success", "Interview Configured", `Created "${res.config.role_title}".`);
      setSelectedCfgId(res.config.id);
      setCfgDraft({ ...cfgDraft, company_name: "", role_title: "", company_profile: "", job_description: "", required_skills: "", knowledge_areas: "" });
      await loadPractice();
    } catch (err) {
      pushToast("error", "Create Failed", err instanceof Error ? err.message : "Could not create config.");
    }
  };

  const inputCls =
    "w-full rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100";

  const radarData = reportData?.session.report_json?.competency_scores
    ? Object.entries(reportData.session.report_json.competency_scores).map(([k, v]) => ({
        competency: COMP_LABELS[k] || k,
        score: v,
      }))
    : [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="flex items-center gap-1.5 text-sm font-semibold text-zinc-950 dark:text-zinc-50">
            <Sparkles className="h-4 w-4 text-amber-500" />
            Adaptive AI Interview &amp; Evaluation Platform
          </h3>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            IRT-adaptive difficulty (Easy → Medium → Hard) with follow-up probing, 30-min voice/text timer, integrity monitoring, 5-competency infographic reports &amp; cohort ranking (Problem 14.009).
          </p>
        </div>
        <div className="inline-flex flex-wrap rounded-lg border border-zinc-200 bg-zinc-100/80 p-0.5 text-xs dark:border-zinc-800 dark:bg-zinc-900">
          <button type="button" onClick={() => setSubTab("practice")} className={`rounded-md px-3 py-1 font-medium ${subTab === "practice" ? "bg-white text-zinc-950 shadow-2xs dark:bg-zinc-800 dark:text-white" : "text-zinc-600 dark:text-zinc-400"}`}>
            Interview Practice
          </button>
          <button type="button" onClick={() => setSubTab("report")} disabled={!reportData} className={`rounded-md px-3 py-1 font-medium disabled:opacity-40 ${subTab === "report" ? "bg-white text-zinc-950 shadow-2xs dark:bg-zinc-800 dark:text-white" : "text-zinc-600 dark:text-zinc-400"}`}>
            Infographic Report
          </button>
          {isStaff && (
            <button type="button" onClick={() => setSubTab("staff")} className={`rounded-md px-3 py-1 font-medium ${subTab === "staff" ? "bg-white text-zinc-950 shadow-2xs dark:bg-zinc-800 dark:text-white" : "text-zinc-600 dark:text-zinc-400"}`}>
              Placement Cell Console
            </button>
          )}
        </div>
      </div>

      {error && <ErrorState message={error} onRetry={() => void loadPractice()} />}

      {subTab === "practice" && activeSessId && currentTurn && activeCfg && (
        <Card className="p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-zinc-200 pb-3 dark:border-zinc-800">
            <div>
              <h4 className="text-sm font-semibold">{activeCfg.company_name} — {activeCfg.role_title}</h4>
              <p className="text-[11px] text-zinc-500">Turn {currentTurn.turn_no} · Topic: <strong>{currentTurn.topic}</strong> · IRT θ = <strong>{theta.toFixed(2)}</strong></p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={currentTurn.difficulty === "hard" ? "rose" : currentTurn.difficulty === "medium" ? "amber" : "emerald"}>
                {currentTurn.difficulty.toUpperCase()}
              </Badge>
              {currentTurn.is_followup && <Badge tone="amber">Follow-up Probe</Badge>}
              <Badge tone={integrityScore >= 80 ? "emerald" : "rose"}>
                <ShieldAlert className="mr-1 inline h-3 w-3" /> Integrity: {integrityScore}
              </Badge>
              {secondsLeft !== null && (
                <Badge tone={secondsLeft < 180 ? "rose" : "slate"}>
                  <Clock className="mr-1 inline h-3 w-3" /> {formatMMSS(secondsLeft)}
                </Badge>
              )}
              <button
                type="button"
                onClick={() => {
                  if (!document.fullscreenElement) {
                    void document.documentElement.requestFullscreen?.().catch(() => undefined);
                  } else {
                    void document.exitFullscreen?.().catch(() => undefined);
                  }
                }}
                className="rounded border border-zinc-300 px-2 py-1 text-[11px] hover:bg-zinc-100 dark:border-zinc-700"
              >
                Fullscreen
              </button>
              <button
                type="button"
                onClick={() => void api.finishAiSession(activeSessId).then(async () => { const id = activeSessId; setActiveSessId(null); await loadPractice(); await openReport(id); })}
                className="rounded border border-zinc-300 px-2 py-1 text-[11px] hover:bg-zinc-100 dark:border-zinc-700"
              >
                Finish Early
              </button>
            </div>
          </div>

          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] text-zinc-500">
              <span>Progress: Question {Math.min(currentTurn.turn_no, activeCfg.question_count)} / {activeCfg.question_count}</span>
              <span>Target depth: 40–120 words · STAR + trade-offs</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-200 dark:bg-zinc-800">
              <div
                className="h-full bg-emerald-600 transition-all"
                style={{ width: `${Math.min(100, Math.round((currentTurn.turn_no / Math.max(activeCfg.question_count, 1)) * 100))}%` }}
              />
            </div>
          </div>

          <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-4 space-y-2 dark:border-zinc-800 dark:bg-zinc-900/50">
            <div className="flex items-start justify-between gap-2">
              <p className="text-sm font-medium leading-relaxed text-zinc-900 dark:text-zinc-100">{currentTurn.question_text}</p>
              <button type="button" onClick={() => speakQuestion(currentTurn.question_text)} className="shrink-0 rounded-md border border-zinc-300 p-1.5 hover:bg-zinc-200 dark:border-zinc-700 dark:hover:bg-zinc-800" aria-label="Read question aloud">
                <Volume2 className="h-4 w-4" />
              </button>
            </div>
          </div>

          <textarea
            rows={5}
            className={inputCls}
            value={answer}
            onChange={(e) => { setAnswer(e.target.value); if (sourceUsed !== "voice") setSourceUsed("text"); }}
            placeholder="Type your response or click Speak Answer for live microphone auto-transcription…"
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={toggleMicDictation} className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium ${listening ? "border-rose-500 bg-rose-50 text-rose-700 dark:bg-rose-950/40" : "border-zinc-300 hover:bg-zinc-100 dark:border-zinc-700"}`}>
                {listening ? <><MicOff className="h-3.5 w-3.5" /> Stop Listening</> : <><Mic className="h-3.5 w-3.5" /> Speak Answer (ASR)</>}
              </button>
              <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-500">
                <input type="checkbox" checked={autoSpeak} onChange={(e) => setAutoSpeak(e.target.checked)} />
                Auto-read questions (TTS)
              </label>
              <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-500">
                <input type="checkbox" checked={includeAi} onChange={(e) => setIncludeAi(e.target.checked)} disabled={!profile?.ai_consent || !serverFlags.ai_configured} />
                Gemini rubric &amp; Q&amp;A
              </label>
              <span className="text-[11px] tabular-nums text-zinc-500">
                {answer.trim() ? answer.trim().split(/\s+/).length : 0} words
              </span>
            </div>
            <button type="button" disabled={submitting || !answer.trim()} onClick={() => void handleSubmitAnswer()} className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-4 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900">
              <Send className="h-3.5 w-3.5" /> {submitting ? "Scoring…" : "Submit Answer"}
            </button>
          </div>

          {lastFeedback && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50/50 p-3 text-xs space-y-2 dark:border-emerald-900/60 dark:bg-emerald-950/20">
              <p className="font-semibold">Previous Turn Score: {lastFeedback.score}/100 (θ → {Number(lastFeedback.theta_after).toFixed(2)})</p>
              <p className="text-zinc-700 dark:text-zinc-300">{lastFeedback.feedback_text}</p>
              {lastFeedback.bars_evidence && (
                <div className="grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3 text-[10px]">
                  {Object.entries(lastFeedback.bars_evidence).map(([k, info]) => (
                    <div key={k} className="rounded border border-emerald-200/70 bg-white/80 p-1.5 dark:border-emerald-900/40 dark:bg-zinc-950/50">
                      <p className="font-semibold">{COMP_LABELS[k] || k}: L{info.level} ({info.label})</p>
                      {info.evidence_quote && <p className="italic text-zinc-500 line-clamp-2">&ldquo;{info.evidence_quote}&rdquo;</p>}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </Card>
      )}

      {subTab === "practice" && !activeSessId && (
        <div className="space-y-4">
          <Card className="p-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="font-semibold">Session Setup &amp; Basic Identity Check</h4>
              <Badge tone="slate">Zero third-party biometric storage</Badge>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <input className={`${inputCls} max-w-[160px]`} placeholder="Department (CSE, IT…)" value={dept} onChange={(e) => setDept(e.target.value)} />
              <select className={`${inputCls} max-w-[180px]`} value={mode} onChange={(e) => setMode(e.target.value as "mixed" | "text" | "voice")}>
                <option value="mixed">Mode: Voice + Text</option>
                <option value="text">Mode: Text Only</option>
                <option value="voice">Mode: Voice Preferred</option>
              </select>
              <button type="button" onClick={() => void toggleWebcamCheck()} className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 px-3 py-1.5 font-medium hover:bg-zinc-100 dark:border-zinc-700">
                <Camera className="h-3.5 w-3.5" /> {camActive ? "Stop Preview" : "Webcam Check"}
              </button>
              <label className="inline-flex items-center gap-1.5 text-[11px]">
                <input type="checkbox" checked={identityAck} onChange={(e) => setIdentityAck(e.target.checked)} />
                I confirm I am completing this interview myself (logs SHA-256 session acknowledgment).
              </label>
            </div>
            {camActive && <video ref={videoRef} autoPlay muted playsInline className="h-28 w-40 rounded-lg border border-zinc-300 object-cover" />}
          </Card>

          {loading ? (
            <LoadingState label="Loading configured mock interviews…" />
          ) : configs.length === 0 ? (
            <EmptyState title="No active AI interviews configured" description="Placement staff can configure an interview from a job description in the Placement Cell Console." />
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {configs.map((cfg) => (
                <Card key={cfg.id} className="p-4 space-y-2.5 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <h4 className="text-sm font-semibold">{cfg.company_name} — {cfg.role_title}</h4>
                        {cfg.is_demo && <Badge tone="amber">DEMO</Badge>}
                      </div>
                      <p className="text-[11px] text-zinc-500">{cfg.duration_minutes} min · {cfg.question_count} adaptive Qs · Shortlist cutoff {cfg.shortlist_cutoff}/100</p>
                    </div>
                  </div>
                  <p className="text-zinc-600 dark:text-zinc-400 line-clamp-3">{cfg.job_description}</p>
                  <div className="flex flex-wrap gap-1">
                    {cfg.required_skills.slice(0, 6).map((s) => <Badge key={s} tone="slate">{s}</Badge>)}
                  </div>
                  <button type="button" onClick={() => void startSession(cfg)} className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3.5 py-1.5 font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900">
                    <Sparkles className="h-3.5 w-3.5" /> Start Adaptive Interview
                  </button>
                </Card>
              ))}
            </div>
          )}

          {mySessions.length > 0 && (
            <Card className="p-4 space-y-3 text-xs">
              <h4 className="font-semibold">My Longitudinal Readiness History</h4>
              {mySessions.filter((s) => s.overall_score !== null).length >= 2 && (
                <div className="h-40 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={[...mySessions].filter((s) => s.overall_score !== null).reverse().map((s, i) => ({ attempt: `#${i + 1}`, score: s.overall_score }))}>
                      <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} />
                      <XAxis dataKey="attempt" fontSize={10} />
                      <YAxis domain={[0, 100]} fontSize={10} />
                      <Tooltip />
                      <Line type="monotone" dataKey="score" name="Readiness Score" stroke="#059669" strokeWidth={2} dot />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              )}
              <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {mySessions.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <div>
                      <span className="font-medium">{s.ai_interview_configs?.company_name} — {s.ai_interview_configs?.role_title}</span>
                      <p className="text-[11px] text-zinc-500">θ {Number(s.current_theta).toFixed(2)} · Integrity {s.integrity_score} · {new Date(s.started_at).toLocaleDateString()}</p>
                    </div>
                    <div className="flex items-center gap-2">
                      {s.overall_score !== null && <Badge tone={s.shortlisted ? "emerald" : "amber"}>{s.overall_score}/100</Badge>}
                      <button type="button" onClick={() => void openReport(s.id)} className="rounded border border-zinc-300 px-2.5 py-1 text-[11px] hover:bg-zinc-100 dark:border-zinc-700">
                        View Report
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      )}

      {subTab === "report" && reportData && (
        <div className="space-y-4">
          <Card className="p-4 sm:p-5 space-y-4 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-base font-semibold">{reportData.config.company_name} — {reportData.config.role_title}</h4>
                <p className="text-zinc-500">
                  Overall: <strong>{reportData.session.overall_score ?? 0}/100</strong> · Peak Difficulty:{" "}
                  <strong>{reportData.session.report_json.peak_difficulty ?? "easy"}</strong> · IRT θ:{" "}
                  <strong>{Number(reportData.session.current_theta).toFixed(2)}</strong> · Integrity:{" "}
                  <strong>{reportData.session.integrity_score}/100</strong>
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Badge tone={reportData.session.shortlisted ? "emerald" : "amber"}>
                  <Award className="mr-1 inline h-3 w-3" /> {reportData.session.shortlisted ? "Shortlist Ready" : "Keep Practicing"}
                </Badge>
                <button type="button" onClick={() => window.print()} className="inline-flex items-center gap-1 rounded border border-zinc-300 px-2.5 py-1 text-[11px] hover:bg-zinc-100 dark:border-zinc-700">
                  <Printer className="h-3 w-3" /> Print Report
                </button>
              </div>
            </div>

            <div className="grid gap-4 lg:grid-cols-2">
              <div className="h-64 w-full">
                <p className="mb-1 text-[11px] font-semibold">5-Competency Radar</p>
                <ResponsiveContainer width="100%" height="100%">
                  <RadarChart data={radarData}>
                    <PolarGrid />
                    <PolarAngleAxis dataKey="competency" fontSize={10} />
                    <PolarRadiusAxis domain={[0, 100]} fontSize={9} />
                    <Radar dataKey="score" stroke="#18181b" fill="#10b981" fillOpacity={0.35} />
                    <Tooltip />
                  </RadarChart>
                </ResponsiveContainer>
              </div>
              <div className="h-64 w-full">
                <p className="mb-1 text-[11px] font-semibold">Turn Score &amp; IRT Trajectory</p>
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={reportData.session.report_json.trajectory ?? []}>
                    <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} />
                    <XAxis dataKey="turn" fontSize={11} />
                    <YAxis domain={[0, 100]} fontSize={11} />
                    <Tooltip />
                    <Line type="monotone" dataKey="score" name="Score" stroke="#059669" strokeWidth={2} dot />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="grid gap-3 md:grid-cols-3">
              <div className="rounded-lg border border-emerald-200 bg-emerald-50/40 p-3 space-y-1 dark:border-emerald-900/50 dark:bg-emerald-950/20">
                <p className="font-semibold text-emerald-800 dark:text-emerald-300">Strengths</p>
                {(reportData.session.report_json.strengths ?? []).map((s) => <p key={s}>• {s}</p>)}
              </div>
              <div className="rounded-lg border border-amber-200 bg-amber-50/40 p-3 space-y-1 dark:border-amber-900/50 dark:bg-amber-950/20">
                <p className="font-semibold text-amber-800 dark:text-amber-300">Skill &amp; Rubric Gaps</p>
                {(reportData.session.report_json.gaps ?? []).length === 0 ? <p>No major gaps flagged.</p> : (reportData.session.report_json.gaps ?? []).map((g) => <p key={g}>• {g}</p>)}
              </div>
              <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 space-y-1 dark:border-zinc-800 dark:bg-zinc-900/50">
                <p className="font-semibold">Improvement Advice</p>
                {(reportData.session.report_json.advice ?? []).map((a) => <p key={a}>• {a}</p>)}
              </div>
            </div>

            {reportData.session.report_json.bars_summary && (
              <div className="space-y-1.5 border-t border-zinc-200 pt-3 dark:border-zinc-800">
                <h5 className="font-semibold">HireVue-Style BARS Competency Rubric (L1–L4)</h5>
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5 text-[11px]">
                  {Object.entries(reportData.session.report_json.bars_summary).map(([k, b]) => (
                    <div key={k} className="rounded-lg border border-zinc-200 p-2 dark:border-zinc-800">
                      <p className="font-semibold">{COMP_LABELS[k] || k}</p>
                      <Badge tone={b.level >= 3 ? "emerald" : b.level === 2 ? "amber" : "rose"}>L{b.level}: {b.label}</Badge>
                      <p className="mt-1 text-[10px] text-zinc-500">{b.anchor}</p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="space-y-1.5 border-t border-zinc-200 pt-3 dark:border-zinc-800">
              <h5 className="font-semibold">Session Integrity Audit Trail (Score: {reportData.session.integrity_score}/100)</h5>
              <p className="text-[11px] text-zinc-500">
                Tab switches: {reportData.session.tab_switch_count} · Window blurs: {reportData.session.blur_count} · Paste events: {reportData.session.paste_count} · Fullscreen exits: {reportData.session.fullscreen_exit_count}
              </p>
              {(reportData.events ?? []).length > 0 && (
                <ul className="max-h-32 overflow-y-auto rounded border border-zinc-200 bg-zinc-50 p-2 text-[10px] space-y-0.5 dark:border-zinc-800 dark:bg-zinc-900/50">
                  {(reportData.events ?? []).map((ev) => (
                    <li key={ev.id}>• <strong>{ev.event_type}</strong> — {new Date(ev.created_at).toLocaleTimeString()}</li>
                  ))}
                </ul>
              )}
            </div>

            <div className="space-y-2 border-t border-zinc-200 pt-3 dark:border-zinc-800">
              <h5 className="font-semibold">Turn-by-Turn Transcript &amp; Model Answers</h5>
              {reportData.turns.map((t) => (
                <div key={t.id} className="rounded-lg border border-zinc-200 p-3 space-y-1 dark:border-zinc-800">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-medium">Turn {t.turn_no} · {t.topic} ({t.difficulty}{t.is_followup ? ", probe" : ""})</span>
                    {t.score !== null && <Badge tone={t.score >= 70 ? "emerald" : "amber"}>{t.score}/100</Badge>}
                  </div>
                  <p className="text-zinc-800 dark:text-zinc-200"><strong>Q:</strong> {t.question_text}</p>
                  <p className="text-zinc-600 dark:text-zinc-400"><strong>Your Answer ({t.transcript_source}):</strong> {t.answer_text || "(Skipped)"}</p>
                  {t.feedback_text && <p className="text-zinc-700 dark:text-zinc-300"><strong>Feedback:</strong> {t.feedback_text}</p>}
                  {t.model_answer && <p className="rounded bg-zinc-50 p-2 text-[11px] text-zinc-600 dark:bg-zinc-900 dark:text-zinc-400"><strong>Model Answer Guide:</strong> {t.model_answer}</p>}
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      {subTab === "staff" && isStaff && (
        <div className="space-y-4">
          <Card className="p-4 sm:p-5">
            <form onSubmit={handleCreateConfig} className="space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h4 className="text-sm font-semibold">Placement Cell Interview Configurator</h4>
                <button
                  type="button"
                  onClick={() => setCfgDraft({
                    company_name: "Campus Cloud Corp",
                    role_title: "Full-Stack Software Engineer",
                    company_profile: "Cloud-native SaaS engineering team.",
                    job_description: "Build React + FastAPI services backed by PostgreSQL with clean testing, Docker CI/CD, and strong DSA fundamentals.",
                    required_skills: "python, react, typescript, sql, docker, rest",
                    knowledge_areas: "DSA, REST APIs, SQL Indexing, System Design, Testing",
                    target_department: "",
                    duration_minutes: 30,
                    question_count: 8,
                    shortlist_cutoff: 70,
                  })}
                  className="rounded border border-zinc-300 px-2.5 py-1 text-[11px] hover:bg-zinc-100 dark:border-zinc-700"
                >
                  Load SDE Template
                </button>
              </div>
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                <input required className={inputCls} placeholder="Company name" value={cfgDraft.company_name} onChange={(e) => setCfgDraft({ ...cfgDraft, company_name: e.target.value })} />
                <input required className={inputCls} placeholder="Role title" value={cfgDraft.role_title} onChange={(e) => setCfgDraft({ ...cfgDraft, role_title: e.target.value })} />
                <input className={inputCls} placeholder="Required skills (comma-sep)" value={cfgDraft.required_skills} onChange={(e) => setCfgDraft({ ...cfgDraft, required_skills: e.target.value })} />
                <input className={inputCls} placeholder="Knowledge areas (comma-sep)" value={cfgDraft.knowledge_areas} onChange={(e) => setCfgDraft({ ...cfgDraft, knowledge_areas: e.target.value })} />
                <input className={inputCls} type="number" min={5} max={90} value={cfgDraft.duration_minutes} onChange={(e) => setCfgDraft({ ...cfgDraft, duration_minutes: Number(e.target.value) || 30 })} aria-label="Duration minutes" />
                <input className={inputCls} type="number" min={3} max={20} value={cfgDraft.question_count} onChange={(e) => setCfgDraft({ ...cfgDraft, question_count: Number(e.target.value) || 8 })} aria-label="Question count" />
                <input className={inputCls} type="number" min={0} max={100} value={cfgDraft.shortlist_cutoff} onChange={(e) => setCfgDraft({ ...cfgDraft, shortlist_cutoff: Number(e.target.value) || 70 })} aria-label="Shortlist cutoff" />
                <input className={inputCls} placeholder="Department filter (blank=all)" value={cfgDraft.target_department} onChange={(e) => setCfgDraft({ ...cfgDraft, target_department: e.target.value })} />
              </div>
              <textarea required minLength={10} rows={2} className={inputCls} placeholder="Job description (used for adaptive prompt grounding & rubric keywords)…" value={cfgDraft.job_description} onChange={(e) => setCfgDraft({ ...cfgDraft, job_description: e.target.value })} />
              <button type="submit" className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-4 py-1.5 font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900">
                <Plus className="h-3.5 w-3.5" /> Publish Interview Config
              </button>
            </form>
          </Card>

          <Card className="p-4 sm:p-5 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-sm font-semibold">Cohort Ranking, Percentiles &amp; Shortlist Generator</h4>
              <div className="flex flex-wrap items-center gap-2">
                <select className="rounded border border-zinc-300 bg-white px-2.5 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-950" value={selectedCfgId} onChange={(e) => setSelectedCfgId(e.target.value)}>
                  {configs.map((c) => <option key={c.id} value={c.id}>{c.company_name} — {c.role_title}</option>)}
                </select>
                <label className="flex items-center gap-1.5 text-[11px]">
                  Cutoff: <strong>{cutoffDraft}</strong>
                  <input type="range" min={30} max={95} value={cutoffDraft} onChange={(e) => setCutoffDraft(Number(e.target.value))} onMouseUp={() => void loadCohort(selectedCfgId, cutoffDraft)} onTouchEnd={() => void loadCohort(selectedCfgId, cutoffDraft)} />
                </label>
                {selectedCfgId && (
                  <button type="button" onClick={() => void api.staffExportCohortCsv(selectedCfgId, cutoffDraft).catch((e) => pushToast("error", "Export Failed", e.message))} className="inline-flex items-center gap-1 rounded border border-zinc-300 px-2.5 py-1 text-[11px] hover:bg-zinc-100 dark:border-zinc-700">
                    <Download className="h-3 w-3" /> Export Shortlist CSV
                  </button>
                )}
              </div>
            </div>

            {cohort && (
              <>
                <div className="flex flex-wrap gap-2">
                  <Badge tone="slate">Completed: {cohort.total_completed}</Badge>
                  <Badge tone="slate">Cohort Avg: {cohort.avg_score}/100</Badge>
                  <Badge tone="emerald"><CheckCircle2 className="mr-1 inline h-3 w-3" /> Shortlisted: {cohort.shortlisted_count}</Badge>
                </div>
                {cohort.by_department.length > 0 && (
                  <div className="h-44 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={cohort.by_department}>
                        <CartesianGrid strokeDasharray="3 3" strokeOpacity={0.25} />
                        <XAxis dataKey="department" fontSize={11} />
                        <YAxis domain={[0, 100]} fontSize={11} />
                        <Tooltip />
                        <Bar dataKey="avg_score" name="Dept Avg Score" fill="#059669" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                )}
                {cohort.rankings.length === 0 ? (
                  <EmptyState title="No completed sessions yet" description="Once students finish this interview, rankings, percentiles, and shortlist rows appear here." />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[11px]">
                      <thead className="border-b border-zinc-200 text-zinc-500 dark:border-zinc-800">
                        <tr><th className="py-1.5">Rank</th><th>Candidate</th><th>Dept</th><th>Score</th><th>Percentile</th><th>θ</th><th>Integrity</th><th>Shortlist</th></tr>
                      </thead>
                      <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800">
                        {cohort.rankings.map((r) => (
                          <tr key={r.session_id}>
                            <td className="py-1.5 font-semibold">#{r.rank}</td>
                            <td className="font-mono">{r.candidate_ref}</td>
                            <td>{r.department}</td>
                            <td>{r.overall_score}/100</td>
                            <td>{r.percentile}th</td>
                            <td>{r.final_theta.toFixed(2)}</td>
                            <td>{r.integrity_score}</td>
                            <td><Badge tone={r.shortlisted ? "emerald" : "slate"}>{r.shortlisted ? "YES" : "NO"}</Badge></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </>
            )}
          </Card>
        </div>
      )}
    </div>
  );
}
