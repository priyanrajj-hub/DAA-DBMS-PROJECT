import React, { useCallback, useEffect, useState } from "react";
import { Briefcase, CheckCircle2, FileText, Plus, ShieldCheck } from "lucide-react";
import { api } from "../api/client";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../components/Toast";
import { Badge, Card, EmptyState, ErrorState, LoadingState } from "../components/UiPrimitives";

type OpenJob = Awaited<ReturnType<typeof api.listOpenJobs>>["jobs"][number];
type MyApp = Awaited<ReturnType<typeof api.listMyApplications>>["applications"][number];
type Applicant = Awaited<ReturnType<typeof api.hrListApplicants>>["applicants"][number];

const STATUS_OPTIONS = ["applied", "reviewing", "shortlisted", "interview", "offer", "rejected"] as const;

export function JobsAndHrPage() {
  const { profile } = useAuth();
  const { pushToast } = useToast();
  const isVerifiedHr = profile?.role === "admin" || (profile?.role === "hr" && profile?.hr_status === "verified");
  const [subTab, setSubTab] = useState<"board" | "hr">(isVerifiedHr ? "hr" : "board");

  const [jobs, setJobs] = useState<OpenJob[]>([]);
  const [myApps, setMyApps] = useState<MyApp[]>([]);
  const [hrJobs, setHrJobs] = useState<OpenJob[]>([]);
  const [selectedJobId, setSelectedJobId] = useState<string>("");
  const [applicants, setApplicants] = useState<Applicant[]>([]);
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

  useEffect(() => {
    if (subTab === "board") void loadBoard();
    else void loadHr();
  }, [subTab, loadBoard, loadHr]);

  const handleApply = async (jobId: string) => {
    try {
      await api.applyToJob(jobId);
      pushToast("success", "Application Submitted", "Your profile was opted in for this role.");
      await loadBoard();
    } catch (e) {
      pushToast("error", "Apply Failed", e instanceof Error ? e.message : "Unable to apply.");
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
                  <div className="flex items-center justify-between pt-1">
                    {j.my_application ? (
                      <div className="flex items-center gap-2 text-xs">
                        <Badge tone="emerald"><CheckCircle2 className="h-3 w-3" /> {j.my_application.status}</Badge>
                        {j.my_application.status !== "withdrawn" && (
                          <button type="button" onClick={() => void api.withdrawApplication(j.my_application!.id).then(loadBoard)} className="underline text-zinc-500 hover:text-rose-600">Withdraw</button>
                        )}
                      </div>
                    ) : (
                      <button type="button" onClick={() => void handleApply(j.id)} className="rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900">
                        Opt in & Apply
                      </button>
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
                <select className="rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950" value={selectedJobId} onChange={(e) => setSelectedJobId(e.target.value)}>
                  {hrJobs.map((j) => <option key={j.id} value={j.id}>{j.title} ({j.status})</option>)}
                </select>
                <select className="rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs dark:border-zinc-700 dark:bg-zinc-950" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
                  <option value="">All statuses</option>
                  {STATUS_OPTIONS.map((s) => <option key={s} value={s}>{s}</option>)}
                </select>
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
                      <select
                        value={a.status}
                        aria-label="Update candidate status"
                        onChange={(e) => void api.hrUpdateAppStatus(a.id, e.target.value).then(loadHr)}
                        className="rounded-md border border-zinc-300 bg-white px-2 py-1 text-[11px] dark:border-zinc-700 dark:bg-zinc-950"
                      >
                        {STATUS_OPTIONS.map((s) => <option key={s} value={s}>{s}</option>)}
                      </select>
                    </div>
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
                          void api.hrAddNote(a.id, txt).then(() => { setNoteDrafts({ ...noteDrafts, [a.id]: "" }); return loadHr(); });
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
    </div>
  );
}
