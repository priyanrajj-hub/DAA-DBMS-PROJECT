import React, { useCallback, useEffect, useState } from "react";
import {
  Award,
  CheckCircle2,
  Code2,
  Download,
  ExternalLink,
  FileText,
  FolderGit2,
  GraduationCap,
  Plus,
  RefreshCw,
  Save,
  ShieldAlert,
  Sparkles,
  Trash2,
  Upload,
} from "lucide-react";
import { api } from "../api/client";
import { useAuth } from "../contexts/AuthContext";
import { useToast } from "../components/Toast";
import { isSafeHttpsUrl } from "../lib/supabase";
import { Badge, Card, EmptyState, ErrorState, LoadingState } from "../components/UiPrimitives";

export interface ResumeRow {
  id: string;
  version: number;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  sha256: string;
  is_active: boolean;
  created_at: string;
}

interface EducationRow {
  id: string;
  institution: string;
  degree: string;
  field_of_study: string;
  start_year: number | null;
  end_year: number | null;
  grade: string;
  highlights: string;
}

interface SkillRow {
  id: string;
  skill_name: string;
  proficiency: "beginner" | "intermediate" | "advanced";
  source: "manual" | "resume";
}

interface ProjectRow {
  id: string;
  title: string;
  description: string;
  tech_stack: string[];
  repo_url: string;
  live_url: string;
}

interface CertificateRow {
  id: string;
  title: string;
  issuer: string;
  issued_date: string | null;
  credential_url: string;
}

export function StudentProfilePage({
  onResumesChanged,
}: {
  onResumesChanged?: (resumes: ResumeRow[]) => void;
}) {
  const { refreshProfile, signOut } = useAuth();
  const { pushToast } = useToast();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const [form, setForm] = useState({
    full_name: "",
    headline: "",
    portfolio_url: "",
    github_url: "",
    email_visible: false,
    ai_consent: false,
    branch: "",
    degree: "",
    grad_year: "",
    cgpa: "",
    bio: "",
    location: "",
    linkedin_url: "",
    instagram_url: "",
    leetcode_username: "",
    contact_email: "",
    contact_phone: "",
    open_to_hr_contact: false,
  });
  const [leetcodeStats, setLeetcodeStats] = useState<
    Awaited<ReturnType<typeof api.getFullProfile>>["career_profile"]["leetcode_stats_json"]
  >(null);
  const [savedLeetcodeUsername, setSavedLeetcodeUsername] = useState("");
  const [fetchingLeetcode, setFetchingLeetcode] = useState(false);
  const [aiConsentAt, setAiConsentAt] = useState<string | null>(null);

  const [educations, setEducations] = useState<EducationRow[]>([]);
  const [skills, setSkills] = useState<SkillRow[]>([]);
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [certificates, setCertificates] = useState<CertificateRow[]>([]);
  const [resumes, setResumes] = useState<ResumeRow[]>([]);

  const [eduDraft, setEduDraft] = useState({ institution: "", degree: "", field_of_study: "", start_year: "", end_year: "", grade: "" });
  const [skillDraft, setSkillDraft] = useState<{ skill_name: string; proficiency: "beginner" | "intermediate" | "advanced" }>({ skill_name: "", proficiency: "intermediate" });
  const [projDraft, setProjDraft] = useState({ title: "", description: "", tech_stack: "", repo_url: "", live_url: "" });
  const [certDraft, setCertDraft] = useState({ title: "", issuer: "", issued_date: "", credential_url: "" });
  const [uploading, setUploading] = useState(false);
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.getFullProfile();
      const p = data.profile;
      const cp = data.career_profile;
      setForm({
        full_name: p.full_name || "",
        headline: p.headline || "",
        portfolio_url: p.portfolio_url || "",
        github_url: p.github_url || "",
        email_visible: Boolean(p.email_visible),
        ai_consent: Boolean(p.ai_consent),
        branch: cp.branch || "",
        degree: cp.degree || "",
        grad_year: cp.grad_year ? String(cp.grad_year) : "",
        cgpa: cp.cgpa !== null && cp.cgpa !== undefined ? String(cp.cgpa) : "",
        bio: cp.bio || "",
        location: cp.location || "",
        linkedin_url: cp.linkedin_url || "",
        instagram_url: cp.instagram_url || "",
        leetcode_username: cp.leetcode_username || "",
        contact_email: cp.contact_email || "",
        contact_phone: cp.contact_phone || "",
        open_to_hr_contact: Boolean(cp.open_to_hr_contact),
      });
      setSavedLeetcodeUsername(cp.leetcode_username || "");
      setLeetcodeStats(cp.leetcode_stats_json ?? null);
      setAiConsentAt(p.ai_consent_at ?? null);
      setEducations(data.educations);
      setSkills(data.skills);
      setProjects(data.projects);
      setCertificates(data.certificates);
      setResumes(data.resumes);
      onResumesChanged?.(data.resumes);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load profile.");
    } finally {
      setLoading(false);
    }
  }, [onResumesChanged]);

  useEffect(() => {
    void load();
  }, [load]);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      await api.updateFullProfile({
        full_name: form.full_name,
        headline: form.headline,
        portfolio_url: form.portfolio_url,
        github_url: form.github_url,
        email_visible: form.email_visible,
        ai_consent: form.ai_consent,
        branch: form.branch,
        degree: form.degree,
        grad_year: form.grad_year ? Number(form.grad_year) : null,
        cgpa: form.cgpa ? Number(form.cgpa) : null,
        bio: form.bio,
        location: form.location,
        linkedin_url: form.linkedin_url,
        instagram_url: form.instagram_url,
        leetcode_username: form.leetcode_username,
        contact_email: form.contact_email,
        contact_phone: form.contact_phone,
        open_to_hr_contact: form.open_to_hr_contact,
      });
      await Promise.all([refreshProfile(), load()]);
      pushToast("success", "Profile Saved", "Your career profile and consent settings were updated.");
    } catch (err) {
      pushToast("error", "Save Failed", err instanceof Error ? err.message : "Could not save profile.");
    } finally {
      setSaving(false);
    }
  };

  const handleFetchLeetcode = async () => {
    const trimmed = form.leetcode_username.trim();
    if (!trimmed) {
      pushToast("error", "Missing Username", "Enter your LeetCode username or profile URL first.");
      return;
    }
    setFetchingLeetcode(true);
    try {
      if (trimmed !== savedLeetcodeUsername) {
        await api.updateFullProfile({
          full_name: form.full_name,
          headline: form.headline,
          portfolio_url: form.portfolio_url,
          github_url: form.github_url,
          email_visible: form.email_visible,
          ai_consent: form.ai_consent,
          branch: form.branch,
          degree: form.degree,
          grad_year: form.grad_year ? Number(form.grad_year) : null,
          cgpa: form.cgpa ? Number(form.cgpa) : null,
          bio: form.bio,
          location: form.location,
          linkedin_url: form.linkedin_url,
          instagram_url: form.instagram_url,
          leetcode_username: trimmed,
          contact_email: form.contact_email,
          contact_phone: form.contact_phone,
          open_to_hr_contact: form.open_to_hr_contact,
        });
        setSavedLeetcodeUsername(trimmed);
      }
      const res = await api.refreshMyLeetcode();
      setLeetcodeStats(res.stats);
      setForm((prev) => ({ ...prev, leetcode_username: res.stats.username }));
      setSavedLeetcodeUsername(res.stats.username);
      pushToast("success", "LeetCode Verified", `Synced ${res.stats.total_solved} solved problems for @${res.stats.username}.`);
    } catch (err) {
      pushToast("error", "LeetCode Fetch Failed", err instanceof Error ? err.message : "Could not verify LeetCode profile.");
    } finally {
      setFetchingLeetcode(false);
    }
  };

  const handleUploadResume = async (file: File | null) => {
    if (!file) return;
    setUploading(true);
    try {
      await api.uploadResume(file);
      pushToast("success", "Resume Uploaded", `Stored privately as a new version (${file.name}).`);
      await load();
    } catch (err) {
      pushToast("error", "Upload Rejected", err instanceof Error ? err.message : "Could not upload resume.");
    } finally {
      setUploading(false);
    }
  };

  const handleDownloadResume = async (id: string) => {
    try {
      const res = await api.getResumeDownloadUrl(id);
      window.open(res.url, "_blank", "noopener,noreferrer");
    } catch (err) {
      pushToast("error", "Download Failed", err instanceof Error ? err.message : "Unable to generate signed link.");
    }
  };

  const handleDeleteAllData = async () => {
    setDeleting(true);
    try {
      await api.deleteMyData(deleteConfirm);
      pushToast("info", "Data Deleted", "Your account, resumes, and records were permanently removed.");
      await signOut();
    } catch (err) {
      pushToast("error", "Deletion Failed", err instanceof Error ? err.message : "Confirmation mismatch.");
    } finally {
      setDeleting(false);
    }
  };

  const inputCls =
    "w-full rounded-lg border border-zinc-300 bg-white px-3 py-1.5 text-xs text-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100";

  if (loading) return <LoadingState label="Loading your career profile…" />;
  if (error) return <ErrorState message={error} onRetry={() => void load()} />;

  return (
    <div className="space-y-5">
      <Card className="p-4 sm:p-5">
        <form onSubmit={handleSaveProfile} className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                Student Profile & Privacy Controls
              </h3>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Your details stay private until you opt in to contact or apply to a job.
              </p>
            </div>
            <button
              type="submit"
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
            >
              <Save className="h-3.5 w-3.5" />
              {saving ? "Saving…" : "Save profile"}
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <label className="space-y-1 text-xs">
              <span className="text-zinc-500 dark:text-zinc-400">Full name</span>
              <input className={inputCls} value={form.full_name} maxLength={100} onChange={(e) => setForm({ ...form, full_name: e.target.value })} />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-zinc-500 dark:text-zinc-400">Headline</span>
              <input className={inputCls} value={form.headline} maxLength={160} placeholder="Final-year CSE · Backend & ML" onChange={(e) => setForm({ ...form, headline: e.target.value })} />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-zinc-500 dark:text-zinc-400">Location</span>
              <input className={inputCls} value={form.location} maxLength={80} placeholder="Bengaluru, India" onChange={(e) => setForm({ ...form, location: e.target.value })} />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-zinc-500 dark:text-zinc-400">Degree</span>
              <input className={inputCls} value={form.degree} maxLength={80} placeholder="B.Tech" onChange={(e) => setForm({ ...form, degree: e.target.value })} />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-zinc-500 dark:text-zinc-400">Branch</span>
              <input className={inputCls} value={form.branch} maxLength={40} placeholder="CSE" onChange={(e) => setForm({ ...form, branch: e.target.value })} />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1 text-xs">
                <span className="text-zinc-500 dark:text-zinc-400">Grad year</span>
                <input className={inputCls} type="number" min={2000} max={2040} value={form.grad_year} onChange={(e) => setForm({ ...form, grad_year: e.target.value })} />
              </label>
              <label className="space-y-1 text-xs">
                <span className="text-zinc-500 dark:text-zinc-400">CGPA (/10)</span>
                <input className={inputCls} type="number" step="0.01" min={0} max={10} value={form.cgpa} onChange={(e) => setForm({ ...form, cgpa: e.target.value })} />
              </label>
            </div>
            <label className="space-y-1 text-xs">
              <span className="text-zinc-500 dark:text-zinc-400">GitHub URL (https://github.com/…)</span>
              <input className={inputCls} value={form.github_url} placeholder="https://github.com/username" onChange={(e) => setForm({ ...form, github_url: e.target.value })} />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-zinc-500 dark:text-zinc-400">LinkedIn URL (https://linkedin.com/…)</span>
              <input className={inputCls} value={form.linkedin_url} placeholder="https://linkedin.com/in/username" onChange={(e) => setForm({ ...form, linkedin_url: e.target.value })} />
            </label>
            <label className="space-y-1 text-xs">
              <span className="text-zinc-500 dark:text-zinc-400">Portfolio URL (https://…)</span>
              <input className={inputCls} value={form.portfolio_url} placeholder="https://yoursite.dev" onChange={(e) => setForm({ ...form, portfolio_url: e.target.value })} />
            </label>
          </div>

          <div className="space-y-3 border-t border-zinc-200 pt-3 dark:border-zinc-800">
            <div>
              <h4 className="text-xs font-semibold text-zinc-900 dark:text-zinc-100">
                Connected Accounts for HR Testing
              </h4>
              <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Shared only with verified HR when you apply or opt in. LinkedIn &amp; Instagram use validated profile links (zero scraping); LeetCode pulls live stats via public GraphQL.
              </p>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <label className="space-y-1 text-xs">
                <span className="text-zinc-500 dark:text-zinc-400">Contact Email (for HR)</span>
                <input
                  className={inputCls}
                  type="email"
                  maxLength={160}
                  value={form.contact_email}
                  placeholder="you@domain.com"
                  onChange={(e) => setForm({ ...form, contact_email: e.target.value })}
                />
              </label>
              <label className="space-y-1 text-xs">
                <span className="text-zinc-500 dark:text-zinc-400">Phone (optional, for HR call)</span>
                <input
                  className={inputCls}
                  type="tel"
                  maxLength={25}
                  value={form.contact_phone}
                  placeholder="+91 98765 43210"
                  onChange={(e) => setForm({ ...form, contact_phone: e.target.value })}
                />
              </label>
              <label className="space-y-1 text-xs">
                <span className="text-zinc-500 dark:text-zinc-400">Instagram Handle or URL</span>
                <input
                  className={inputCls}
                  maxLength={120}
                  value={form.instagram_url}
                  placeholder="@handle or https://instagram.com/handle"
                  onChange={(e) => setForm({ ...form, instagram_url: e.target.value })}
                />
              </label>
              <div className="space-y-1 text-xs">
                <span className="text-zinc-500 dark:text-zinc-400">LeetCode Username or URL</span>
                <div className="flex gap-1.5">
                  <input
                    className={inputCls}
                    maxLength={120}
                    value={form.leetcode_username}
                    placeholder="username or leetcode.com/u/…"
                    onChange={(e) => setForm({ ...form, leetcode_username: e.target.value })}
                  />
                  <button
                    type="button"
                    disabled={fetchingLeetcode}
                    onClick={() => void handleFetchLeetcode()}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-zinc-300 px-2.5 py-1.5 text-[11px] font-medium text-zinc-800 hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  >
                    <RefreshCw className={`h-3 w-3 ${fetchingLeetcode ? "animate-spin" : ""}`} />
                    {fetchingLeetcode ? "Fetching…" : "Fetch & Verify"}
                  </button>
                </div>
              </div>
            </div>

            {leetcodeStats && (
              <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-3 text-xs space-y-2 dark:border-zinc-800 dark:bg-zinc-900/50">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Code2 className="h-4 w-4 text-amber-600 dark:text-amber-400" />
                    {isSafeHttpsUrl(leetcodeStats.profile_url) ? (
                      <a
                        href={leetcodeStats.profile_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 font-semibold text-zinc-900 underline hover:text-zinc-700 dark:text-zinc-100"
                      >
                        LeetCode: {leetcodeStats.username}
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    ) : (
                      <span className="font-semibold">LeetCode: {leetcodeStats.username}</span>
                    )}
                    <Badge tone="emerald">{leetcodeStats.total_solved} solved</Badge>
                    <Badge tone="slate">E {leetcodeStats.easy}</Badge>
                    <Badge tone="amber">M {leetcodeStats.medium}</Badge>
                    <Badge tone="rose">H {leetcodeStats.hard}</Badge>
                  </div>
                  <span className="text-[10px] text-zinc-500 dark:text-zinc-400">
                    {leetcodeStats.source} · {new Date(leetcodeStats.fetched_at).toLocaleString()}
                  </span>
                </div>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-zinc-600 dark:text-zinc-400">
                  {leetcodeStats.ranking != null && <span>Global rank: <strong>#{leetcodeStats.ranking.toLocaleString()}</strong></span>}
                  {leetcodeStats.contest_rating != null && <span>Contest rating: <strong>{leetcodeStats.contest_rating}</strong> ({leetcodeStats.contest_attended} contests)</span>}
                  {leetcodeStats.languages.length > 0 && (
                    <span>
                      Top languages: {leetcodeStats.languages.slice(0, 4).map((l) => `${l.language} (${l.solved})`).join(", ")}
                    </span>
                  )}
                </div>
                {leetcodeStats.recent_accepted.length > 0 && (
                  <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px]">
                    <span className="text-zinc-500 dark:text-zinc-400">Recent AC:</span>
                    {leetcodeStats.recent_accepted.slice(0, 3).map((r) => (
                      isSafeHttpsUrl(r.url) ? (
                        <a key={r.url} href={r.url} target="_blank" rel="noreferrer" className="underline text-zinc-700 hover:text-zinc-950 dark:text-zinc-300 dark:hover:text-white">
                          {r.title}
                        </a>
                      ) : (
                        <span key={r.title}>{r.title}</span>
                      )
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>

          <label className="block space-y-1 text-xs">
            <span className="text-zinc-500 dark:text-zinc-400">Short bio</span>
            <textarea className={inputCls} rows={2} maxLength={800} value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })} />
          </label>

          <div className="grid gap-2 border-t border-zinc-200 pt-3 sm:grid-cols-2 dark:border-zinc-800">
            <label className="inline-flex items-start gap-2 text-xs text-zinc-700 dark:text-zinc-300">
              <input type="checkbox" className="mt-0.5 rounded border-zinc-300" checked={form.ai_consent} onChange={(e) => setForm({ ...form, ai_consent: e.target.checked })} />
              <span>
                <span className="inline-flex items-center gap-1 font-medium">
                  <Sparkles className="h-3.5 w-3.5 text-zinc-500" />
                  Consent to optional AI processing
                </span>
                <span className="block text-[11px] text-zinc-500 dark:text-zinc-400">
                  Allows sending PII-redacted resume/README excerpts to Gemini when you explicitly click AI feedback.
                  {aiConsentAt && ` Consented ${new Date(aiConsentAt).toLocaleDateString()}.`}
                </span>
              </span>
            </label>
            <label className="inline-flex items-start gap-2 text-xs text-zinc-700 dark:text-zinc-300">
              <input type="checkbox" className="mt-0.5 rounded border-zinc-300" checked={form.open_to_hr_contact} onChange={(e) => setForm({ ...form, open_to_hr_contact: e.target.checked })} />
              <span>
                <span className="font-medium">Opt in to verified HR discovery</span>
                <span className="block text-[11px] text-zinc-500 dark:text-zinc-400">
                  Off by default. When enabled, verified HR can view your career profile for relevant openings.
                </span>
              </span>
            </label>
          </div>
        </form>
      </Card>

      {/* Private Resume Storage & Version History */}
      <Card className="p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-zinc-700 dark:text-zinc-300" />
            <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
              Private Resumes & Version History
            </h3>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg bg-zinc-900 px-3 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200">
            <Upload className="h-3.5 w-3.5" />
            <span>{uploading ? "Uploading…" : "Upload PDF / DOCX / TXT"}</span>
            <input
              type="file"
              accept=".pdf,.docx,.txt"
              className="sr-only"
              disabled={uploading}
              onChange={(e) => {
                void handleUploadResume(e.target.files?.[0] ?? null);
                e.target.value = "";
              }}
            />
          </label>
        </div>

        {resumes.length === 0 ? (
          <EmptyState title="No saved resumes yet" description="Upload a PDF, DOCX, or UTF-8 .txt resume (max 2 MB) to your private owner-only Supabase bucket." />
        ) : (
          <ul className="divide-y divide-zinc-100 dark:divide-zinc-800/70">
            {resumes.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-xs">
                <div className="space-y-0.5">
                  <div className="flex items-center gap-2">
                    <span className="font-medium text-zinc-900 dark:text-zinc-100">{r.file_name}</span>
                    <Badge tone="slate">v{r.version}</Badge>
                    {r.is_active && <Badge tone="emerald">Active</Badge>}
                  </div>
                  <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                    {(r.size_bytes / 1024).toFixed(1)} KB · {new Date(r.created_at).toLocaleString()} · sha256:{r.sha256.slice(0, 8)}
                  </p>
                </div>
                <div className="flex items-center gap-1.5">
                  {!r.is_active && (
                    <button
                      type="button"
                      onClick={() => void api.activateResume(r.id).then(load).catch((e) => pushToast("error", "Failed", e.message))}
                      className="inline-flex items-center gap-1 rounded-md border border-zinc-300 px-2 py-1 text-[11px] hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                    >
                      <CheckCircle2 className="h-3 w-3" /> Set active
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => void handleDownloadResume(r.id)}
                    className="inline-flex items-center gap-1 rounded-md border border-zinc-300 px-2 py-1 text-[11px] hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
                  >
                    <Download className="h-3 w-3" /> Download
                  </button>
                  <button
                    type="button"
                    aria-label={`Delete resume version ${r.version}`}
                    onClick={() => void api.deleteResume(r.id).then(load).catch((e) => pushToast("error", "Delete Failed", e.message))}
                    className="inline-flex items-center rounded-md border border-rose-200 px-2 py-1 text-[11px] text-rose-700 hover:bg-rose-50 dark:border-rose-900 dark:text-rose-400 dark:hover:bg-rose-950/40"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Card>

      {/* Skills */}
      <Card className="p-4 sm:p-5 space-y-3">
        <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">Skills</h3>
        <div className="flex flex-wrap gap-1.5">
          {skills.length === 0 ? (
            <span className="text-xs text-zinc-500 dark:text-zinc-400">No skills added yet.</span>
          ) : (
            skills.map((s) => (
              <span key={s.id} className="inline-flex items-center gap-1.5 rounded-full border border-zinc-200 bg-zinc-50 px-2.5 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-900">
                <span className="font-medium">{s.skill_name}</span>
                <span className="text-[10px] text-zinc-500">{s.proficiency}</span>
                <button
                  type="button"
                  aria-label={`Remove skill ${s.skill_name}`}
                  onClick={() => void api.deleteProfileSkill(s.id).then(load).catch((e) => pushToast("error", "Delete Failed", e instanceof Error ? e.message : "Failed."))}
                  className="text-zinc-400 hover:text-rose-600"
                >
                  ×
                </button>
              </span>
            ))
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          <input className={`${inputCls} max-w-[200px]`} placeholder="e.g. python, docker, sql" value={skillDraft.skill_name} onChange={(e) => setSkillDraft({ ...skillDraft, skill_name: e.target.value })} />
          <select className={`${inputCls} max-w-[140px]`} value={skillDraft.proficiency} onChange={(e) => setSkillDraft({ ...skillDraft, proficiency: e.target.value as SkillRow["proficiency"] })}>
            <option value="beginner">Beginner</option>
            <option value="intermediate">Intermediate</option>
            <option value="advanced">Advanced</option>
          </select>
          <button
            type="button"
            onClick={() => {
              if (!skillDraft.skill_name.trim()) return;
              void api.addProfileSkill(skillDraft).then(() => { setSkillDraft({ ...skillDraft, skill_name: "" }); return load(); }).catch((e) => pushToast("error", "Error", e.message));
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
          >
            <Plus className="h-3.5 w-3.5" /> Add skill
          </button>
        </div>
      </Card>

      {/* Education + Projects + Certificates */}
      <div className="grid gap-4 lg:grid-cols-2">
        <Card className="p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2">
            <GraduationCap className="h-4 w-4 text-zinc-700 dark:text-zinc-300" />
            <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">Education</h3>
          </div>
          {educations.map((ed) => (
            <div key={ed.id} className="flex items-start justify-between gap-2 rounded-lg border border-zinc-200 p-2.5 text-xs dark:border-zinc-800">
              <div>
                <p className="font-semibold">{ed.degree}{ed.field_of_study ? ` · ${ed.field_of_study}` : ""}</p>
                <p className="text-zinc-500 dark:text-zinc-400">{ed.institution} {ed.start_year || ed.end_year ? `(${ed.start_year ?? ""}–${ed.end_year ?? ""})` : ""} {ed.grade ? `· ${ed.grade}` : ""}</p>
              </div>
              <button type="button" aria-label={`Delete education ${ed.institution}`} onClick={() => void api.deleteEducation(ed.id).then(load).catch((e) => pushToast("error", "Delete Failed", e instanceof Error ? e.message : "Failed."))} className="text-zinc-400 hover:text-rose-600"><Trash2 className="h-3.5 w-3.5" /></button>
            </div>
          ))}
          <div className="grid grid-cols-2 gap-2">
            <input className={inputCls} placeholder="Institution" value={eduDraft.institution} onChange={(e) => setEduDraft({ ...eduDraft, institution: e.target.value })} />
            <input className={inputCls} placeholder="Degree (e.g. B.Tech)" value={eduDraft.degree} onChange={(e) => setEduDraft({ ...eduDraft, degree: e.target.value })} />
            <input className={inputCls} placeholder="Field of study" value={eduDraft.field_of_study} onChange={(e) => setEduDraft({ ...eduDraft, field_of_study: e.target.value })} />
            <input className={inputCls} placeholder="Grade / CGPA" value={eduDraft.grade} onChange={(e) => setEduDraft({ ...eduDraft, grade: e.target.value })} />
          </div>
          <button
            type="button"
            onClick={() => {
              if (!eduDraft.institution.trim() || !eduDraft.degree.trim()) return;
              void api.addEducation({
                institution: eduDraft.institution,
                degree: eduDraft.degree,
                field_of_study: eduDraft.field_of_study,
                start_year: eduDraft.start_year ? Number(eduDraft.start_year) : null,
                end_year: eduDraft.end_year ? Number(eduDraft.end_year) : null,
                grade: eduDraft.grade,
              }).then(() => { setEduDraft({ institution: "", degree: "", field_of_study: "", start_year: "", end_year: "", grade: "" }); return load(); }).catch((e) => pushToast("error", "Error", e.message));
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
          >
            <Plus className="h-3.5 w-3.5" /> Add education
          </button>
        </Card>

        <Card className="p-4 sm:p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Award className="h-4 w-4 text-zinc-700 dark:text-zinc-300" />
            <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">Certificates</h3>
          </div>
          {certificates.map((c) => (
            <div key={c.id} className="flex items-start justify-between gap-2 rounded-lg border border-zinc-200 p-2.5 text-xs dark:border-zinc-800">
              <div>
                <p className="font-semibold">{c.title}</p>
                <p className="text-zinc-500 dark:text-zinc-400">{c.issuer}{c.issued_date ? ` · ${c.issued_date}` : ""}</p>
              </div>
              <button type="button" aria-label={`Delete certificate ${c.title}`} onClick={() => void api.deleteCertificate(c.id).then(load).catch((e) => pushToast("error", "Delete Failed", e instanceof Error ? e.message : "Failed."))} className="text-zinc-400 hover:text-rose-600"><Trash2 className="h-3.5 w-3.5" /></button>
            </div>
          ))}
          <div className="grid grid-cols-2 gap-2">
            <input className={inputCls} placeholder="Certificate title" value={certDraft.title} onChange={(e) => setCertDraft({ ...certDraft, title: e.target.value })} />
            <input className={inputCls} placeholder="Issuer" value={certDraft.issuer} onChange={(e) => setCertDraft({ ...certDraft, issuer: e.target.value })} />
            <input className={inputCls} type="date" value={certDraft.issued_date} onChange={(e) => setCertDraft({ ...certDraft, issued_date: e.target.value })} />
            <input className={inputCls} placeholder="Credential URL (https://)" value={certDraft.credential_url} onChange={(e) => setCertDraft({ ...certDraft, credential_url: e.target.value })} />
          </div>
          <button
            type="button"
            onClick={() => {
              if (!certDraft.title.trim() || !certDraft.issuer.trim()) return;
              void api.addCertificate(certDraft).then(() => { setCertDraft({ title: "", issuer: "", issued_date: "", credential_url: "" }); return load(); }).catch((e) => pushToast("error", "Error", e.message));
            }}
            className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
          >
            <Plus className="h-3.5 w-3.5" /> Add certificate
          </button>
        </Card>
      </div>

      <Card className="p-4 sm:p-5 space-y-3">
        <div className="flex items-center gap-2">
          <FolderGit2 className="h-4 w-4 text-zinc-700 dark:text-zinc-300" />
          <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">Projects</h3>
        </div>
        {projects.map((pr) => (
          <div key={pr.id} className="flex items-start justify-between gap-2 rounded-lg border border-zinc-200 p-2.5 text-xs dark:border-zinc-800">
            <div className="space-y-0.5">
              <p className="font-semibold">{pr.title}</p>
              {pr.description && <p className="text-zinc-600 dark:text-zinc-400">{pr.description}</p>}
              <p className="text-[11px] text-zinc-500">{pr.tech_stack.join(", ")}</p>
            </div>
            <button type="button" aria-label={`Delete project ${pr.title}`} onClick={() => void api.deleteProject(pr.id).then(load).catch((e) => pushToast("error", "Delete Failed", e instanceof Error ? e.message : "Failed."))} className="text-zinc-400 hover:text-rose-600"><Trash2 className="h-3.5 w-3.5" /></button>
          </div>
        ))}
        <div className="grid gap-2 sm:grid-cols-2">
          <input className={inputCls} placeholder="Project title" value={projDraft.title} onChange={(e) => setProjDraft({ ...projDraft, title: e.target.value })} />
          <input className={inputCls} placeholder="Tech stack (comma-separated)" value={projDraft.tech_stack} onChange={(e) => setProjDraft({ ...projDraft, tech_stack: e.target.value })} />
          <input className={inputCls} placeholder="GitHub Repo URL (https://)" value={projDraft.repo_url} onChange={(e) => setProjDraft({ ...projDraft, repo_url: e.target.value })} />
          <input className={inputCls} placeholder="Live URL (https://)" value={projDraft.live_url} onChange={(e) => setProjDraft({ ...projDraft, live_url: e.target.value })} />
        </div>
        <textarea className={inputCls} rows={2} placeholder="Brief description and impact" value={projDraft.description} onChange={(e) => setProjDraft({ ...projDraft, description: e.target.value })} />
        <button
          type="button"
          onClick={() => {
            if (!projDraft.title.trim()) return;
            void api.addProject({
              title: projDraft.title,
              description: projDraft.description,
              tech_stack: projDraft.tech_stack.split(",").map((s) => s.trim()).filter(Boolean),
              repo_url: projDraft.repo_url,
              live_url: projDraft.live_url,
            }).then(() => { setProjDraft({ title: "", description: "", tech_stack: "", repo_url: "", live_url: "" }); return load(); }).catch((e) => pushToast("error", "Error", e.message));
          }}
          className="inline-flex items-center gap-1 rounded-lg border border-zinc-300 px-3 py-1.5 text-xs font-medium hover:bg-zinc-100 dark:border-zinc-700 dark:hover:bg-zinc-800"
        >
          <Plus className="h-3.5 w-3.5" /> Add project
        </button>
      </Card>

      {/* Danger Zone: Delete My Data */}
      <Card className="border-rose-200 p-4 sm:p-5 dark:border-rose-900/60">
        <div className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-rose-600 dark:text-rose-400" />
          <div className="flex-1 space-y-2 text-xs">
            <h3 className="font-semibold text-rose-700 dark:text-rose-300">Delete My Data</h3>
            <p className="text-zinc-600 dark:text-zinc-400">
              Permanently deletes your profile, education, projects, certificates, resumes, chat attachments, and auth account. Type <code className="font-mono font-semibold">DELETE MY DATA</code> to confirm.
            </p>
            <div className="flex flex-wrap gap-2">
              <input className={`${inputCls} max-w-[220px]`} value={deleteConfirm} onChange={(e) => setDeleteConfirm(e.target.value)} placeholder="DELETE MY DATA" aria-label="Confirm delete my data" />
              <button
                type="button"
                disabled={deleting || deleteConfirm.trim().toUpperCase() !== "DELETE MY DATA"}
                onClick={() => void handleDeleteAllData()}
                className="rounded-lg bg-rose-700 px-3 py-1.5 font-medium text-white hover:bg-rose-800 disabled:opacity-40"
              >
                {deleting ? "Deleting…" : "Permanently delete"}
              </button>
            </div>
          </div>
        </div>
      </Card>
    </div>
  );
}
