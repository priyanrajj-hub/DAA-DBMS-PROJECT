import React, { useCallback, useEffect, useState } from "react";
import { Briefcase, CheckCircle2, ClipboardCheck, Code2, Copy, Download, ExternalLink, FileText, Globe, Mail, Phone, PhoneCall, Plus, RefreshCw, ShieldCheck, ScanSearch, UserCheck, Video } from "lucide-react";
import { api } from "../api/client";
import { useAuth } from "../contexts/AuthContext";
import { isSafeHttpsUrl } from "../lib/supabase";
import { useToast } from "../components/Toast";
import { Badge, Card, EmptyState, ErrorState, LoadingState } from "../components/UiPrimitives";
import { VideoCallModal } from "../components/VideoCallModal";

type OpenJob = Awaited<ReturnType<typeof api.listOpenJobs>>["jobs"][number];
type MyApp = Awaited<ReturnType<typeof api.listMyApplications>>["applications"][number];
type Applicant = Awaited<ReturnType<typeof api.hrListApplicants>>["applicants"][number];
type SavedResume = Awaited<ReturnType<typeof api.getFullProfile>>["resumes"][number];
type CandidateProfile = Awaited<ReturnType<typeof api.hrGetCandidateProfile>>;

const STATUS_OPTIONS = ["applied", "reviewing", "shortlisted", "interview", "offer", "rejected"] as const;
const JOB_STATUS_OPTIONS = ["open", "draft", "closed"] as const;

export function JobsAndHrPage() {
  const { session, profile } = useAuth();
  const { pushToast } = useToast();
  const isVerifiedHr = profile?.role === "admin" || (profile?.role === "hr" && profile?.hr_status === "verified");
  const [subTab, setSubTab] = useState<"board" | "hr">(isVerifiedHr ? "hr" : "board");

  const [jobs, setJobs] = useState<OpenJob[]>([]);
  const [myApps, setMyApps] = useState<MyApp[]>([]);
  const [savedResumes, setSavedResumes] = useState<SavedResume[]>([]);
  const [selectedResumeByJob, setSelectedResumeByJob] = useState<Record<string, string>>({});
  const [hrJobs, setHrJobs] = useState<OpenJob[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string>("");
  const [applicants, setApplicants] = useState<Applicant[]>([]);
  const [expandedProfiles, setExpandedProfiles] = useState<Record<string, CandidateProfile>>({});
  const [loadingProfileId, setLoadingProfileId] = useState<string | null>(null);
  const [hrAssessments, setHrAssessments] = useState<{ id: string; title: string; status: string }[]>([]);
  const [assignPick, setAssignPick] = useState<Record<string, string>>({});
  const [liveLcByApp, setLiveLcByApp] = useState<Record<string, NonNullable<CandidateProfile["connected_accounts"]["leetcode_stats"]>>>({});
  const [testingLcId, setTestingLcId] = useState<string | null>(null);
  const [liveJobsData, setLiveJobsData] = useState<Awaited<ReturnType<typeof api.getPublicLiveJobs>> | null>(null);
  const [liveQuery, setLiveQuery] = useState("software");
  const [liveSource, setLiveSource] = useState("");
  const [liveRemoteOnly, setLiveRemoteOnly] = useState(false);
  const [loadingLiveJobs, setLoadingLiveJobs] = useState(false);
  const [emailOpenId, setEmailOpenId] = useState<string | null>(null);
  const [emailDrafts, setEmailDrafts] = useState<Record<string, { subject: string; body: string }>>({});
  const [sendingEmailId, setSendingEmailId] = useState<string | null>(null);
  const [emailResultByApp, setEmailResultByApp] = useState<Record<string, { email_sent: boolean; provider_status: string; mailto_url: string | null }>>({});
  const [scanByApp, setScanByApp] = useState<Record<string, Awaited<ReturnType<typeof api.hrLiveScanCandidate>>>>({});
  const [scanningId, setScanningId] = useState<string | null>(null);
  const [activeCall, setActiveCall] = useState<{ appId: string; roomKey: string; peerName: string; jitsiUrl: string } | null>(null);
  const [statusFilter, setStatusFilter] = useState("");
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [jobDraft, setJobDraft] = useState({ company_name: profile?.company_name || "", title: "", description: "", location: "Remote", work_mode: "remote", salary_range: "", required_skills: "", min_cgpa: "" });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadBoard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [jRes, aRes] = await Promise.all([api.listOpenJobs(), api.listMyApplications()]);
      setJobs(jRes.jobs);
      setMyApps(aRes.applications);
      try {
        const pRes = await api.getFullProfile();
        setSavedResumes(pRes.resumes);
      } catch {
        setSavedResumes([]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load jobs.");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadHr = useCallback(async () => {
    if (!isVerifiedHr) return;
    setLoading(true);
    setError(null);
    try {
      const jRes = await api.hrListJobs();
      setHrJobs(jRes.jobs);
      void api.hrListAssessments()
        .then((res) => setHrAssessments(res.assessments))
        .catch(() => setHrAssessments([]));
      const nextId = selectedJobId || jRes.jobs[0]?.id || "";
      setSelectedJobId(nextId);
      if (nextId) {
        const aRes = await api.hrListApplicants(nextId, statusFilter);
        setApplicants(aRes.applicants);
      } else {
        setApplicants([]);
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Failed to load HR workspace.");
    } finally {
      setLoading(false);
    }
  }, [isVerifiedHr, selectedJobId, statusFilter]);

  const loadLiveMarket = useCallback(async (roleQ: string, src: string, remOnly: boolean) => {
    setLoadingLiveJobs(true);
    try {
      const res = await api.getPublicLiveJobs({ role: roleQ, source: src, remoteOnly: remOnly, limit: 18 });
      setLiveJobsData(res);
    } catch {
      setLiveJobsData(null);
    } finally {
      setLoadingLiveJobs(false);
    }
  }, []);

  useEffect(() => {
    if (subTab === "board") {
      void loadBoard();
      void loadLiveMarket(liveQuery, liveSource, liveRemoteOnly);
    } else {
      void loadHr();
    }
  }, [subTab, loadBoard, loadHr, loadLiveMarket, liveSource, liveRemoteOnly]); // eslint-disable-line react-hooks/exhaustive-deps

  const handleApply = async (jobId: string) => {
    try {
      const activeId = savedResumes.find((r) => r.is_active)?.id || "";
      const chosenId = selectedResumeByJob[jobId] ?? activeId;
      await api.applyToJob(jobId, "", chosenId || undefined);
      pushToast("success", "Application Submitted", "Your profile was opted in for this role.");
      await loadBoard();
    } catch (e) {
      pushToast("error", "Apply Failed", e instanceof Error ? e.message : "Unable to apply.");
    }
  };

  const handleToggleCandidateProfile = async (appId: string) => {
    if (expandedProfiles[appId]) {
      setExpandedProfiles((prev) => {
        const next = { ...prev };
        delete next[appId];
        return next;
      });
      return;
    }
    setLoadingProfileId(appId);
    try {
      const data = await api.hrGetCandidateProfile(appId);
      setExpandedProfiles((prev) => ({ ...prev, [appId]: data }));
    } catch (e) {
      pushToast("error", "Profile Unavailable", e instanceof Error ? e.message : "Could not load opted-in profile.");
    } finally {
      setLoadingProfileId(null);
    }
  };

  const handlePostJob = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await api.hrCreateJob({
        company_name: jobDraft.company_name,
        title: jobDraft.title,
        description: jobDraft.description,
        location: jobDraft.location,
        work_mode: jobDraft.work_mode,
        salary_range: jobDraft.salary_range,
        required_skills: jobDraft.required_skills.split(",").map((s) => s.trim()).filter(Boolean),
        min_cgpa: jobDraft.min_cgpa ? Number(jobDraft.min_cgpa) : null,
        status: "open",
      });
      setJobDraft({ ...jobDraft, title: "", description: "", required_skills: "", salary_range: "", min_cgpa: "" });
      pushToast("success", "Job Posted", "Role is now open for opt-in applications.");
      await loadHr();
    } catch (err) {
      pushToast("error", "Post Failed", err instanceof Error ? err.message : "Could not post job.");
    }
  };

  const inputCls =
    "w-full rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100";

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="inline-flex rounded-lg border border-zinc-200 bg-zinc-100/80 p-0.5 text-xs dark:border-zinc-800 dark:bg-zinc-900">
          <button type="button" onClick={() => setSubTab("board")} className={`rounded-md px-3 py-1 font-medium ${subTab === "board" ? "bg-white text-zinc-950 shadow-2xs dark:bg-zinc-800 dark:text-white" : "text-zinc-600 dark:text-zinc-400"}`}>
            Student Job Board
          </button>
          {isVerifiedHr && (
            <button type="button" onClick={() => setSubTab("hr")} className={`rounded-md px-3 py-1 font-medium ${subTab === "hr" ? "bg-white text-zinc-950 shadow-2xs dark:bg-zinc-800 dark:text-white" : "text-zinc-600 dark:text-zinc-400"}`}>
              HR Workspace
            </button>
          )}
        </div>
        <Badge tone="slate">
          <ShieldCheck className="h-3 w-3" />
          Human decides every hire
        </Badge>
      </div>

      {error && <ErrorState message={error} onRetry={() => void (subTab === "board" ? loadBoard() : loadHr())} />}
      {loading && <LoadingState label="Loading jobs…" />}

      {!loading && subTab === "board" && (
        <div className="space-y-4">
          {jobs.length === 0 ? (
            <EmptyState title="No open postings right now" description="Verified HR teams can post open roles here. Students opt in explicitly to share their profile." />
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {jobs.map((j) => (
                <Card key={j.id} className="p-4 space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      <div className="flex items-center gap-2">
                        <h4 className="text-sm font-semibold">{j.title}</h4>
                        {j.is_demo && <Badge tone="amber">DEMO</Badge>}
                      </div>
                      <p className="text-xs text-zinc-500">{j.company_name} · {j.location} ({j.work_mode}) {j.salary_range && `· ${j.salary_range}`}</p>
                    </div>
                    <Briefcase className="h-4 w-4 text-zinc-400 shrink-0" />
                  </div>
                  <p className="text-xs text-zinc-600 dark:text-zinc-400 line-clamp-3">{j.description}</p>
                  <div className="flex flex-wrap gap-1">
                    {j.required_skills.map((s) => <Badge key={s} tone="slate">{s}</Badge>)}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    {j.my_application ? (
                      <div className="flex items-center gap-2 text-xs">
                        <Badge tone="emerald"><CheckCircle2 className="h-3 w-3" /> {j.my_application.status}</Badge>
                        {j.my_application.status !== "withdrawn" && (
                          <button
                            type="button"
                            onClick={() =>
                              void api.withdrawApplication(j.my_application!.id)
                                .then(loadBoard)
                                .catch((err) => pushToast("error", "Withdraw Failed", err instanceof Error ? err.message : "Could not withdraw application."))
                            }
                            className="underline text-zinc-500 hover:text-rose-600"
                          >
                            Withdraw
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center gap-2">
                        {savedResumes.length > 0 && (
                          <select
                            aria-label={`Select resume for ${j.title}`}
                            value={selectedResumeByJob[j.id] ?? (savedResumes.find((r) => r.is_active)?.id || "")}
                            onChange={(e) => setSelectedResumeByJob((prev) => ({ ...prev, [j.id]: e.target.value }))}
                            className="rounded-md border border-zinc-300 bg-white px-2 py-1 text-[11px] dark:border-zinc-700 dark:bg-zinc-950"
                          >
                            <option value="">No resume attached</option>
                            {savedResumes.map((r) => (
                              <option key={r.id} value={r.id}>
                                v{r.version}: {r.file_name}
                              </option>
                            ))}
                          </select>
                        )}
                        <button type="button" onClick={() => void handleApply(j.id)} className="rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900">
                          Opt in & Apply
                        </button>
                      </div>
                    )}
                  </div>
                </Card>
              ))}
            </div>
          )}

          {myApps.length > 0 && (
            <Card className="p-4 space-y-2">
              <h4 className="text-sm font-semibold">My Applications</h4>
              <ul className="divide-y divide-zinc-100 text-xs dark:divide-zinc-800">
                {myApps.map((a) => (
                  <li key={a.id} className="flex items-center justify-between py-2">
                    <span>{a.job_postings?.title || "Role"} · {a.job_postings?.company_name || ""}</span>
                    <div className="flex items-center gap-2">
                      <span className="tabular-nums text-zinc-500">Match est. {a.match_score}/100</span>
                      <Badge tone="slate">{a.status}</Badge>
                    </div>
                  </li>
                ))}
              </ul>
            </Card>
          )}

          <Card className="p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                  Live Real-World Market Jobs
                  {liveJobsData ? ` (${liveJobsData.total_pool_size}+ live pool)` : ""}
                </h4>
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Aggregated from official public APIs (Jobicy, Arbeitnow &amp; Remotive, cached 6h, zero scraping). Copy any JD excerpt straight into Resume ATS Compare.
                </p>
              </div>
              {liveJobsData && (
                <div className="flex flex-wrap gap-1">
                  {Object.entries(liveJobsData.source_counts).map(([k, cnt]) => (
                    <Badge key={k} tone="slate">{k}: {cnt}</Badge>
                  ))}
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <input
                className="min-w-[180px] flex-1 rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                placeholder="Search role (e.g. software, python, data, react, devops)…"
                value={liveQuery}
                onChange={(e) => setLiveQuery(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && void loadLiveMarket(liveQuery, liveSource, liveRemoteOnly)}
              />
              <select
                aria-label="Filter live jobs by source"
                className="rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                value={liveSource}
                onChange={(e) => setLiveSource(e.target.value)}
              >
                <option value="">All sources</option>
                <option value="jobicy">Jobicy</option>
                <option value="arbeitnow">Arbeitnow</option>
                <option value="remotive">Remotive</option>
              </select>
              <label className="inline-flex items-center gap-1.5 text-[11px] text-zinc-600 dark:text-zinc-400">
                <input type="checkbox" checked={liveRemoteOnly} onChange={(e) => setLiveRemoteOnly(e.target.checked)} />
                Remote only
              </label>
              <button
                type="button"
                disabled={loadingLiveJobs}
                onClick={() => void loadLiveMarket(liveQuery, liveSource, liveRemoteOnly)}
                className="rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
              >
                {loadingLiveJobs ? "Searching…" : "Search"}
              </button>
            </div>
            {loadingLiveJobs ? (
              <LoadingState label="Fetching live listings…" />
            ) : !liveJobsData || liveJobsData.jobs.length === 0 ? (
              <EmptyState title="No matching live jobs" description="Try broadening the role query or clearing source/remote filters." />
            ) : (
              <div className="grid gap-2.5 md:grid-cols-2 lg:grid-cols-3 text-xs">
                {liveJobsData.jobs.filter((j) => isSafeHttpsUrl(j.url)).map((j) => (
                  <div key={j.url} className="flex flex-col justify-between gap-2 rounded-lg border border-zinc-200 p-3 dark:border-zinc-800">
                    <div className="space-y-1">
                      <div className="flex items-start gap-2">
                        {isSafeHttpsUrl(j.company_logo) && (
                          <img src={j.company_logo} alt="" className="h-7 w-7 shrink-0 rounded bg-white object-contain p-0.5 border border-zinc-200" loading="lazy" />
                        )}
                        <div className="min-w-0">
                          <a href={j.url} target="_blank" rel="noreferrer" className="font-semibold text-zinc-900 hover:underline dark:text-zinc-100 line-clamp-2">
                            {j.title}
                          </a>
                          <p className="text-[11px] text-zinc-500 truncate">{j.company} · {j.location}</p>
                        </div>
                      </div>
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        <Badge tone="slate">{j.source}</Badge>
                        {j.remote && <Badge tone="emerald">Remote</Badge>}
                        {j.salary && <Badge tone="amber">{j.salary}</Badge>}
                      </div>
                    </div>
                    <div className="flex items-center justify-between gap-2 border-t border-zinc-100 pt-2 text-[11px] dark:border-zinc-800/70">
                      <button
                        type="button"
                        onClick={() => void navigator.clipboard.writeText(`${j.title} — ${j.company}\n\n${j.description_excerpt}`).then(() => pushToast("success", "JD Copied", "Paste into Resume ATS Compare.")).catch(() => pushToast("error", "Copy Failed", "Could not copy."))}
                        className="inline-flex items-center gap-1 text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100"
                      >
                        <Copy className="h-3 w-3" /> Copy JD
                      </button>
                      <a href={j.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 font-medium underline">
                        Apply <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {!loading && subTab === "hr" && isVerifiedHr && (
        <div className="space-y-4">
          <Card className="p-4 sm:p-5">
            <form onSubmit={handlePostJob} className="space-y-3">
              <h4 className="text-sm font-semibold">Post a New Job Opening</h4>
              <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                <input required className={inputCls} placeholder="Company name" value={jobDraft.company_name} onChange={(e) => setJobDraft({ ...jobDraft, company_name: e.target.value })} />
                <input required className={inputCls} placeholder="Role title" value={jobDraft.title} onChange={(e) => setJobDraft({ ...jobDraft, title: e.target.value })} />
                <input className={inputCls} placeholder="Required skills (comma-separated)" value={jobDraft.required_skills} onChange={(e) => setJobDraft({ ...jobDraft, required_skills: e.target.value })} />
                <input className={inputCls} placeholder="Location" value={jobDraft.location} onChange={(e) => setJobDraft({ ...jobDraft, location: e.target.value })} />
                <select className={inputCls} value={jobDraft.work_mode} onChange={(e) => setJobDraft({ ...jobDraft, work_mode: e.target.value })}>
                  <option value="remote">Remote</option>
                  <option value="hybrid">Hybrid</option>
                  <option value="onsite">Onsite</option>
                </select>
                <input className={inputCls} type="number" step="0.1" min={0} max={10} placeholder="Min CGPA (optional)" value={jobDraft.min_cgpa} onChange={(e) => setJobDraft({ ...jobDraft, min_cgpa: e.target.value })} />
              </div>
              <textarea required minLength={10} rows={2} className={inputCls} placeholder="Role description and responsibilities…" value={jobDraft.description} onChange={(e) => setJobDraft({ ...jobDraft, description: e.target.value })} />
              <button type="submit" className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900">
                <Plus className="h-3.5 w-3.5" /> Publish opening
              </button>
            </form>
          </Card>

          <Card className="p-4 sm:p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <select aria-label="Select job posting" className="rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950" value={selectedJobId} onChange={(e) => setSelectedJobId(e.target.value)}>
                  {hrJobs.map((j) => <option key={j.id} value={j.id}>{j.title} ({j.status})</option>)}
                </select>
                {selectedJobId && (
                  <select
                    aria-label="Job posting status"
                    className="rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950"
                    value={hrJobs.find((j) => j.id === selectedJobId)?.status || "open"}
                    onChange={(e) => {
                      const next = e.target.value as "draft" | "open" | "closed";
                      void api.hrUpdateJobStatus(selectedJobId, next)
                        .then(() => {
                          pushToast("success", "Job Updated", `Posting set to ${next}.`);
                          return loadHr();
                        })
                        .catch((err) => pushToast("error", "Update Failed", err instanceof Error ? err.message : "Could not update status."));
                    }}
                  >
                    {JOB_STATUS_OPTIONS.map((st) => <option key={st} value={st}>Job: {st}</option>)}
                  </select>
                )}
                <select aria-label="Filter applicants by status" className="rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                  <option value="">All statuses</option>
                  {STATUS_OPTIONS.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
                {selectedJobId && (
                  <button
                    type="button"
                    onClick={() => void api.hrExportApplicantsCsv(selectedJobId, statusFilter).catch((err) => pushToast("error", "Export Failed", err instanceof Error ? err.message : "CSV export failed."))}
                    className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 px-2.5 py-1.5 text-xs font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                  >
                    <Download className="h-3.5 w-3.5" /> Export CSV
                  </button>
                )}
              </div>
              <p className="text-[11px] text-zinc-500">
                Ranked solely on skills, projects, certs & CGPA threshold (never name, gender, photo, or college brand).
              </p>
            </div>

            {applicants.length === 0 ? (
              <EmptyState title="No opt-in applicants yet" description="Only students who explicitly opt in appear here." />
            ) : (
              <div className="space-y-3">
                {applicants.map((a) => (
                  <div key={a.id} className="rounded-lg border border-zinc-200 p-3 space-y-2 text-xs dark:border-zinc-800">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[11px] text-zinc-500">Candidate {a.student_id.slice(0, 8)}</span>
                        <Badge tone={a.match_score >= 70 ? "emerald" : "amber"}>Fit score: {a.match_score}/100</Badge>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={loadingProfileId === a.id}
                          onClick={() => void handleToggleCandidateProfile(a.id)}
                          className="inline-flex items-center gap-1 rounded-md border border-zinc-300 px-2 py-1 text-[11px] font-medium hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-800"
                        >
                          <UserCheck className="h-3 w-3" />
                          {expandedProfiles[a.id] ? "Hide Profile" : loadingProfileId === a.id ? "Loading…" : "View Profile"}
                        </button>
                        <select
                          value={a.status}
                          aria-label="Update candidate status"
                          onChange={(e) =>
                            void api.hrUpdateAppStatus(a.id, e.target.value)
                              .then(loadHr)
                              .catch((err) => pushToast("error", "Update Failed", err instanceof Error ? err.message : "Could not update status."))
                          }
                          className="rounded-md border border-zinc-300 bg-white px-2 py-1 text-[11px] dark:border-zinc-700 dark:bg-zinc-950"
                        >
                          {STATUS_OPTIONS.map((s) => <option key={s} value={s}>{s}</option>)}
                        </select>
                      </div>
                    </div>
                    {expandedProfiles[a.id] && (() => {
                      const cp = expandedProfiles[a.id];
                      return (
                        <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 space-y-2 text-[11px] dark:border-zinc-800 dark:bg-zinc-900/60">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                              Opted-in Candidate Snapshot ({cp.candidate_ref})
                            </span>
                            {cp.resume_download_url && isSafeHttpsUrl(cp.resume_download_url) && (
                              <a
                                href={cp.resume_download_url}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 font-medium text-emerald-700 underline hover:text-emerald-900 dark:text-emerald-400"
                              >
                                <Download className="h-3 w-3" />
                                Resume: {cp.resume_file_name || "Download"} (60s link)
                              </a>
                            )}
                          </div>
                          {(cp.career_profile.degree || cp.career_profile.branch || cp.career_profile.cgpa != null) && (
                            <p className="text-zinc-600 dark:text-zinc-400">
                              {[cp.career_profile.degree, cp.career_profile.branch, cp.career_profile.grad_year ? `Class of ${cp.career_profile.grad_year}` : null, cp.career_profile.cgpa != null ? `CGPA ${cp.career_profile.cgpa}` : null].filter(Boolean).join(" · ")}
                            </p>
                          )}
                          {cp.career_profile.bio && <p className="text-zinc-700 dark:text-zinc-300">{cp.career_profile.bio}</p>}
                          {cp.connected_accounts && (() => {
                            const ca = cp.connected_accounts;
                            const lcStats = liveLcByApp[a.id] ?? ca.leetcode_stats;
                            const hasAny = Boolean(ca.contact_email || ca.linkedin_url || ca.instagram_url || ca.leetcode_username || ca.github_url || ca.portfolio_url);
                            const draft = emailDrafts[a.id] ?? { subject: `Next steps — ${cp.candidate_ref}`, body: "" };
                            const emailOutcome = emailResultByApp[a.id];
                            return (
                              <div className="rounded-lg border border-zinc-200 bg-white p-2.5 space-y-2 dark:border-zinc-800 dark:bg-zinc-950/60">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="font-semibold text-zinc-900 dark:text-zinc-100">Connected Accounts &amp; Direct Call</span>
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    {ca.contact_phone && (
                                      <a
                                        href={`tel:${ca.contact_phone.replace(/[^\d+]/g, "")}`}
                                        className="inline-flex items-center gap-1 rounded border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-[10px] font-medium text-emerald-800 hover:bg-emerald-100 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                                      >
                                        <Phone className="h-2.5 w-2.5" /> Call {ca.contact_phone}
                                      </a>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const selfId = session?.user.id || "";
                                        const jitsiUrl = `https://meet.jit.si/allociq-${a.id.slice(0, 8)}-${crypto.randomUUID().slice(0, 8)}`;
                                        const roomKey = `${selfId}-${cp.student_id}-${a.id.slice(0, 6)}`;
                                        setActiveCall({ appId: a.id, roomKey, peerName: `Candidate ${cp.candidate_ref}`, jitsiUrl });
                                        void api.hrNotifyCandidateCall(a.id, "webrtc", jitsiUrl)
                                          .then(() => pushToast("success", "Calling Candidate", "In-app video call opened and candidate notified."))
                                          .catch(() => pushToast("info", "Call Opened", "Room opened. Use Jitsi fallback if candidate isn't online."));
                                      }}
                                      className="inline-flex items-center gap-1 rounded bg-zinc-900 px-2 py-0.5 text-[10px] font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900"
                                    >
                                      <Video className="h-2.5 w-2.5" /> Video Call
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const jitsiUrl = `https://meet.jit.si/allociq-${a.id.slice(0, 8)}-${crypto.randomUUID().slice(0, 8)}`;
                                        void api.hrNotifyCandidateCall(a.id, "jitsi", jitsiUrl)
                                          .then(() => {
                                            pushToast("success", "Jitsi Link Sent", "Video call link sent to candidate chat and notifications.");
                                            window.open(jitsiUrl, "_blank", "noopener,noreferrer");
                                          })
                                          .catch((err) => pushToast("error", "Call Link Failed", err instanceof Error ? err.message : "Could not send link."));
                                      }}
                                      className="inline-flex items-center gap-1 rounded border border-zinc-300 px-2 py-0.5 text-[10px] font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                                    >
                                      <PhoneCall className="h-2.5 w-2.5" /> Jitsi Call
                                    </button>
                                    <button
                                      type="button"
                                      disabled={scanningId === a.id}
                                      onClick={() => {
                                        setScanningId(a.id);
                                        void api.hrLiveScanCandidate(a.id)
                                          .then((res) => {
                                            setScanByApp((prev) => ({ ...prev, [a.id]: res }));
                                            pushToast("success", "Live Scan Complete", `Checked ${res.signals_active}/${res.signals_total} signals.`);
                                          })
                                          .catch((err) => pushToast("error", "Scan Failed", err instanceof Error ? err.message : "Could not scan candidate."))
                                          .finally(() => setScanningId(null));
                                      }}
                                      className="inline-flex items-center gap-1 rounded border border-sky-300 bg-sky-50 px-2 py-0.5 text-[10px] font-medium text-sky-800 hover:bg-sky-100 disabled:opacity-50 dark:border-sky-800 dark:bg-sky-950/40 dark:text-sky-300"
                                    >
                                      <ScanSearch className={`h-2.5 w-2.5 ${scanningId === a.id ? "animate-pulse" : ""}`} />
                                      {scanningId === a.id ? "Scanning…" : "Live Scan"}
                                    </button>
                                    {ca.contact_email && (
                                      <button
                                        type="button"
                                        onClick={() => void navigator.clipboard.writeText(ca.contact_email).then(() => pushToast("success", "Copied", ca.contact_email)).catch(() => pushToast("error", "Copy Failed", "Could not copy email."))}
                                        className="inline-flex items-center gap-1 rounded border border-zinc-300 px-2 py-0.5 text-[10px] hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                                      >
                                        <Copy className="h-2.5 w-2.5" /> {ca.contact_email}
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      onClick={() => setEmailOpenId((prev) => (prev === a.id ? null : a.id))}
                                      className="inline-flex items-center gap-1 rounded border border-zinc-300 px-2 py-0.5 text-[10px] font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                                    >
                                      <Mail className="h-2.5 w-2.5" /> Send Email
                                    </button>
                                  </div>
                                </div>
                                {!hasAny ? (
                                  <p className="text-zinc-500">No external accounts connected by this candidate yet.</p>
                                ) : (
                                  <div className="flex flex-wrap gap-2">
                                    {isSafeHttpsUrl(ca.linkedin_url) && (
                                      <a href={ca.linkedin_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded border border-zinc-300 px-2 py-0.5 underline hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">
                                        LinkedIn <ExternalLink className="h-2.5 w-2.5" />
                                      </a>
                                    )}
                                    {isSafeHttpsUrl(ca.instagram_url) && (
                                      <a href={ca.instagram_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded border border-zinc-300 px-2 py-0.5 underline hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">
                                        Instagram <ExternalLink className="h-2.5 w-2.5" />
                                      </a>
                                    )}
                                    {isSafeHttpsUrl(ca.github_url) && (
                                      <a href={ca.github_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded border border-zinc-300 px-2 py-0.5 underline hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">
                                        GitHub <ExternalLink className="h-2.5 w-2.5" />
                                      </a>
                                    )}
                                    {isSafeHttpsUrl(ca.portfolio_url) && (
                                      <a href={ca.portfolio_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded border border-zinc-300 px-2 py-0.5 underline hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800">
                                        Portfolio <ExternalLink className="h-2.5 w-2.5" />
                                      </a>
                                    )}
                                    {ca.leetcode_username && (
                                      <div className="inline-flex items-center gap-1">
                                        {isSafeHttpsUrl(ca.leetcode_url) && (
                                          <a href={ca.leetcode_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded border border-amber-300 bg-amber-50 px-2 py-0.5 text-amber-800 underline dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
                                            <Code2 className="h-2.5 w-2.5" /> LeetCode ({ca.leetcode_username})
                                          </a>
                                        )}
                                        <button
                                          type="button"
                                          disabled={testingLcId === a.id}
                                          onClick={() => {
                                            setTestingLcId(a.id);
                                            void api.hrFetchCandidateLeetcode(a.id)
                                              .then((res) => {
                                                setLiveLcByApp((prev) => ({ ...prev, [a.id]: res.stats }));
                                                pushToast("success", "LeetCode Verified", `${res.stats.total_solved} solved (E:${res.stats.easy} M:${res.stats.medium} H:${res.stats.hard}).`);
                                              })
                                              .catch((err) => pushToast("error", "LeetCode Test Failed", err instanceof Error ? err.message : "Could not fetch stats."))
                                              .finally(() => setTestingLcId(null));
                                          }}
                                          className="inline-flex items-center gap-1 rounded border border-zinc-300 px-2 py-0.5 text-[10px] font-medium hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:hover:bg-zinc-800"
                                        >
                                          <RefreshCw className={`h-2.5 w-2.5 ${testingLcId === a.id ? "animate-spin" : ""}`} />
                                          {testingLcId === a.id ? "Testing…" : "Test Live Stats"}
                                        </button>
                                      </div>
                                    )}
                                  </div>
                                )}
                                {lcStats && (
                                  <div className="rounded bg-zinc-50 px-2 py-1.5 text-[10px] text-zinc-700 dark:bg-zinc-900 dark:text-zinc-300">
                                    <strong>LeetCode Live:</strong> {lcStats.total_solved} solved (E {lcStats.easy} · M {lcStats.medium} · H {lcStats.hard})
                                    {lcStats.ranking != null && ` · Rank #${lcStats.ranking.toLocaleString()}`}
                                    {lcStats.contest_rating != null && ` · Rating ${lcStats.contest_rating}`}
                                    {lcStats.languages.length > 0 && ` · Top: ${lcStats.languages.slice(0, 3).map((l) => l.language).join(", ")}`}
                                  </div>
                                )}
                                {emailOpenId === a.id && (
                                  <div className="space-y-1.5 border-t border-zinc-200 pt-2 dark:border-zinc-800">
                                    <input
                                      className={inputCls}
                                      placeholder="Email subject"
                                      value={draft.subject}
                                      onChange={(e) => setEmailDrafts((prev) => ({ ...prev, [a.id]: { ...draft, subject: e.target.value } }))}
                                    />
                                    <textarea
                                      rows={2}
                                      className={inputCls}
                                      placeholder="Message to candidate (also creates an in-app notification)…"
                                      value={draft.body}
                                      onChange={(e) => setEmailDrafts((prev) => ({ ...prev, [a.id]: { ...draft, body: e.target.value } }))}
                                    />
                                    <div className="flex flex-wrap items-center gap-2">
                                      <button
                                        type="button"
                                        disabled={sendingEmailId === a.id || draft.subject.trim().length < 3 || draft.body.trim().length < 5}
                                        onClick={() => {
                                          setSendingEmailId(a.id);
                                          void api.hrEmailCandidate(a.id, draft.subject, draft.body)
                                            .then((res) => {
                                              setEmailResultByApp((prev) => ({ ...prev, [a.id]: res }));
                                              pushToast(
                                                res.email_sent ? "success" : "info",
                                                res.email_sent ? "Email Sent" : "Notified In-App",
                                                res.email_sent
                                                  ? "Email sent via Resend and candidate notified."
                                                  : "In-app notification sent. Email provider isn't configured — use the mailto link below."
                                              );
                                            })
                                            .catch((err) => pushToast("error", "Send Failed", err instanceof Error ? err.message : "Failed."))
                                            .finally(() => setSendingEmailId(null));
                                        }}
                                        className="rounded bg-zinc-900 px-2.5 py-1 text-[10px] font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
                                      >
                                        {sendingEmailId === a.id ? "Sending…" : "Send Message"}
                                      </button>
                                      {ca.contact_email && (
                                        <a href={`mailto:${encodeURIComponent(ca.contact_email)}`} className="text-[10px] underline text-zinc-600 dark:text-zinc-400">
                                          Open mail client
                                        </a>
                                      )}
                                      {emailOutcome && !emailOutcome.email_sent && emailOutcome.mailto_url && (
                                        <a href={emailOutcome.mailto_url} className="text-[10px] font-medium underline text-amber-700 dark:text-amber-400">
                                          Send via mailto: (Resend not configured)
                                        </a>
                                      )}
                                    </div>
                                  </div>
                                )}
                                {scanByApp[a.id] && (() => {
                                  const sc = scanByApp[a.id];
                                  return (
                                    <div className="space-y-2.5 rounded-lg border border-sky-200 bg-sky-50/40 p-2.5 text-[10px] dark:border-sky-900/60 dark:bg-sky-950/20">
                                      <div className="flex flex-wrap items-center justify-between gap-2">
                                        <span className="font-semibold text-zinc-900 dark:text-zinc-100">
                                          Live Multi-Signal Scan ({sc.signals_active}/{sc.signals_total} signals active)
                                        </span>
                                        <div className="flex items-center gap-1.5">
                                          {sc.overall_estimate !== null && (
                                            <Badge tone={sc.overall_estimate >= 70 ? "emerald" : "amber"}>
                                              Composite Estimate: {sc.overall_estimate}/100
                                            </Badge>
                                          )}
                                          <Badge tone="slate">Advisory only</Badge>
                                        </div>
                                      </div>
                                      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                                        <div className="rounded border border-zinc-200 bg-white p-2 space-y-1 dark:border-zinc-800 dark:bg-zinc-950">
                                          <p className="font-semibold">Resume ATS vs Job</p>
                                          {sc.resume.status === "scanned" ? (
                                            <>
                                              <p className="text-zinc-700 dark:text-zinc-300">Score: <strong>{sc.resume.score}/100</strong></p>
                                              <p className="text-zinc-500">Matched: {(sc.resume.matched_skills ?? []).slice(0, 5).join(", ") || "none"}</p>
                                              {(sc.resume.missing_skills ?? []).length > 0 && (
                                                <p className="text-amber-700 dark:text-amber-400">Missing: {(sc.resume.missing_skills ?? []).slice(0, 5).join(", ")}</p>
                                              )}
                                            </>
                                          ) : <p className="text-zinc-500">{sc.resume.note || "Unavailable"}</p>}
                                        </div>
                                        <div className="rounded border border-zinc-200 bg-white p-2 space-y-1 dark:border-zinc-800 dark:bg-zinc-950">
                                          <p className="font-semibold">GitHub Live</p>
                                          {sc.github.status === "scanned_profile" ? (
                                            <>
                                              <p>Score: <strong>{sc.github.score}/100</strong> · {sc.github.public_repos} repos · ★ {sc.github.total_stars}</p>
                                              <p className="text-zinc-500">Langs: {(sc.github.top_languages ?? []).join(", ") || "—"}</p>
                                            </>
                                          ) : sc.github.status === "scanned_repo" ? (
                                            <p>Repo score: <strong>{sc.github.score}/100</strong> · {String(sc.github.summary?.repo ?? "")}</p>
                                          ) : <p className="text-zinc-500">{sc.github.error || sc.github.note || "Not linked"}</p>}
                                        </div>
                                        <div className="rounded border border-zinc-200 bg-white p-2 space-y-1 dark:border-zinc-800 dark:bg-zinc-950">
                                          <p className="flex items-center gap-1 font-semibold"><Globe className="h-3 w-3" /> Portfolio Live</p>
                                          {sc.portfolio.status === "scanned" ? (
                                            <>
                                              <p>Score: <strong>{sc.portfolio.score ?? "N/A"}</strong> · Broken links: {sc.portfolio.summary?.broken_links?.length ?? 0}</p>
                                              {sc.portfolio.summary?.scores && (
                                                <p className="text-zinc-500">
                                                  Perf {sc.portfolio.summary.scores.performance ?? "—"} · A11y {sc.portfolio.summary.scores.accessibility ?? "—"} · SEO {sc.portfolio.summary.scores.seo ?? "—"}
                                                </p>
                                              )}
                                            </>
                                          ) : <p className="text-zinc-500">{sc.portfolio.error || sc.portfolio.note || "Not linked"}</p>}
                                        </div>
                                        <div className="rounded border border-zinc-200 bg-white p-2 space-y-1 dark:border-zinc-800 dark:bg-zinc-950">
                                          <p className="font-semibold">LeetCode Live</p>
                                          {sc.leetcode.status === "scanned" && sc.leetcode.stats ? (
                                            <p>{sc.leetcode.stats.total_solved} solved (E {sc.leetcode.stats.easy} · M {sc.leetcode.stats.medium} · H {sc.leetcode.stats.hard}){sc.leetcode.stats.ranking != null ? ` · #${sc.leetcode.stats.ranking.toLocaleString()}` : ""}</p>
                                          ) : <p className="text-zinc-500">{sc.leetcode.error || sc.leetcode.note || "Not linked"}</p>}
                                        </div>
                                        <div className="rounded border border-zinc-200 bg-white p-2 space-y-1 sm:col-span-2 dark:border-zinc-800 dark:bg-zinc-950">
                                          <p className="font-semibold">LinkedIn Check (Zero Scraping)</p>
                                          <p className="text-zinc-600 dark:text-zinc-400">{sc.linkedin.note}</p>
                                        </div>
                                      </div>
                                      {sc.improvement_areas.length > 0 && (
                                        <div className="space-y-1 border-t border-sky-200/70 pt-2 dark:border-sky-900/50">
                                          <p className="font-semibold">Improvement Areas &amp; Interview Probes</p>
                                          <ul className="space-y-1">
                                            {sc.improvement_areas.slice(0, 6).map((ia, idx) => (
                                              <li key={`${ia.source}-${idx}`} className="flex items-start gap-1.5">
                                                <Badge tone={ia.priority === "high" ? "rose" : ia.priority === "medium" ? "amber" : "slate"}>{ia.source}</Badge>
                                                <span><strong>{ia.issue}:</strong> {ia.detail}</span>
                                              </li>
                                            ))}
                                          </ul>
                                        </div>
                                      )}
                                      <p className="text-[9px] text-zinc-500">{sc.decision_policy}</p>
                                    </div>
                                  );
                                })()}
                                {hrAssessments.length > 0 && (
                                  <div className="flex flex-wrap items-center gap-1.5 border-t border-zinc-200 pt-2 dark:border-zinc-800">
                                    <ClipboardCheck className="h-3.5 w-3.5 text-zinc-500" />
                                    <select
                                      aria-label="Select assessment to assign"
                                      className="rounded border border-zinc-300 bg-white px-2 py-1 text-[10px] dark:border-zinc-700 dark:bg-zinc-950"
                                      value={assignPick[a.id] ?? hrAssessments[0]?.id ?? ""}
                                      onChange={(e) => setAssignPick((prev) => ({ ...prev, [a.id]: e.target.value }))}
                                    >
                                      {hrAssessments.map((asm) => <option key={asm.id} value={asm.id}>{asm.title} ({asm.status})</option>)}
                                    </select>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const asmId = assignPick[a.id] ?? hrAssessments[0]?.id;
                                        if (!asmId) return;
                                        void api.hrAssignAssessment(asmId, cp.student_id, a.id)
                                          .then(() => pushToast("success", "Assessment Assigned", "Candidate notified to take the test in Assessments."))
                                          .catch((err) => pushToast("error", "Assign Failed", err instanceof Error ? err.message : "Could not assign."));
                                      }}
                                      className="rounded border border-zinc-300 px-2 py-1 text-[10px] font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                                    >
                                      Assign Assessment
                                    </button>
                                  </div>
                                )}
                              </div>
                            );
                          })()}
                          {cp.cover_note && (
                            <p className="italic text-zinc-600 dark:text-zinc-400">Cover note: &ldquo;{cp.cover_note}&rdquo;</p>
                          )}
                          {cp.skills.length > 0 && (
                            <div className="flex flex-wrap gap-1">
                              {cp.skills.map((s) => <Badge key={s.skill_name} tone="slate">{s.skill_name} ({s.proficiency})</Badge>)}
                            </div>
                          )}
                          {cp.projects.length > 0 && (
                            <div className="space-y-1">
                              <p className="font-medium text-zinc-800 dark:text-zinc-200">Projects</p>
                              {cp.projects.map((p, idx) => (
                                <div key={`${p.title}-${idx}`} className="flex flex-wrap items-center gap-2 text-zinc-600 dark:text-zinc-400">
                                  <span className="font-medium text-zinc-800 dark:text-zinc-200">{p.title}</span>
                                  {p.tech_stack.length > 0 && <span>[{p.tech_stack.join(", ")}]</span>}
                                  {isSafeHttpsUrl(p.repo_url) && (
                                    <a href={p.repo_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 underline">
                                      Repo <ExternalLink className="h-2.5 w-2.5" />
                                    </a>
                                  )}
                                  {isSafeHttpsUrl(p.live_url) && (
                                    <a href={p.live_url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 underline">
                                      Live <ExternalLink className="h-2.5 w-2.5" />
                                    </a>
                                  )}
                                </div>
                              ))}
                            </div>
                          )}
                          {cp.certificates.length > 0 && (
                            <p className="text-zinc-600 dark:text-zinc-400">
                              <span className="font-medium text-zinc-800 dark:text-zinc-200">Certificates:</span>{" "}
                              {cp.certificates.map((c) => `${c.title} (${c.issuer})`).join(", ")}
                            </p>
                          )}
                        </div>
                      );
                    })()}
                    <ul className="grid gap-1 sm:grid-cols-2 text-[11px] text-zinc-600 dark:text-zinc-400">
                      {a.match_reasons_json.map((r) => (
                        <li key={r.criterion}>• <span className="font-medium">{r.criterion}:</span> {r.points}/{r.max_points} — {r.detail}</li>
                      ))}
                    </ul>
                    {a.private_notes.length > 0 && (
                      <div className="rounded bg-zinc-50 p-2 text-[11px] dark:bg-zinc-900">
                        <p className="font-semibold flex items-center gap-1"><FileText className="h-3 w-3" /> Private HR Notes</p>
                        {a.private_notes.map((n) => <p key={n.id} className="text-zinc-600 dark:text-zinc-400">• {n.note}</p>)}
                      </div>
                    )}
                    <div className="flex gap-2">
                      <input
                        className={inputCls}
                        placeholder="Add private note (never visible to student)…"
                        value={noteDrafts[a.id] || ""}
                        onChange={(e) => setNoteDrafts({ ...noteDrafts, [a.id]: e.target.value })}
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const txt = (noteDrafts[a.id] || "").trim();
                          if (!txt) return;
                          void api.hrAddNote(a.id, txt)
                            .then(() => { setNoteDrafts({ ...noteDrafts, [a.id]: "" }); return loadHr(); })
                            .catch((err) => pushToast("error", "Note Failed", err instanceof Error ? err.message : "Could not save note."));
                        }}
                        className="rounded-md border border-zinc-300 px-3 py-1 text-[11px] font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800 shrink-0"
                      >
                        Save note
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}
      {activeCall && session?.user.id && (
        <VideoCallModal
          open
          roomKey={activeCall.roomKey}
          selfId={session.user.id}
          peerName={activeCall.peerName}
          onClose={() => setActiveCall(null)}
          onFallbackJitsi={() => {
            window.open(activeCall.jitsiUrl, "_blank", "noopener,noreferrer");
            void api.hrNotifyCandidateCall(activeCall.appId, "jitsi", activeCall.jitsiUrl).catch(() => undefined);
          }}
        />
      )}
    </div>
  );
}
