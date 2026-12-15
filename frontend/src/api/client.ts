import type {
  AiBriefingResponse,
  AiChatResponse,
  AiProviderChoice,
  AlgorithmName,
  AuditLogResponse,
  BenchmarkRow,
  CategoryKind,
  CompareResponse,
  CreateOpeningPayload,
  DashboardResponse,
  DataPreviewResponse,
  DataStudioOverviewResponse,
  FordFulkersonTraceResponse,
  InstitutionConfig,
  InstitutionResponse,
  MatchingGraphResponse,
  OfferStatus,
  OpeningDetailResponse,
  OpeningSummary,
  PipelineIntelligenceResponse,
  RagNamespace,
  RagSearchResponse,
  RagStatus,
  ReadinessResponse,
  SecurityStatus,
  StudentDetailResponse,
  StudentSummary,
  WaitlistPromoteResponse,
} from "../types/api";

const ADMIN_TOKEN_KEY = "allociq_admin_token";

let supabaseTokenGetter: (() => string | null) | null = null;

export function setSupabaseTokenGetter(getter: (() => string | null) | null): void {
  supabaseTokenGetter = getter;
}

export function setStoredAdminToken(token: string | null): void {
  try {
    if (token) {
      sessionStorage.setItem(ADMIN_TOKEN_KEY, token);
    } else {
      sessionStorage.removeItem(ADMIN_TOKEN_KEY);
    }
  } catch {
    // Ignore restricted storage contexts
  }
}

export function getStoredAdminToken(): string | null {
  try {
    return sessionStorage.getItem(ADMIN_TOKEN_KEY);
  } catch {
    return null;
  }
}

export class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.name = "HttpError";
    this.status = status;
  }
}

export function isAuthHttpError(err: unknown): boolean {
  return err instanceof HttpError && (err.status === 401 || err.status === 403);
}

function buildAuthHeaders(base?: HeadersInit): Headers {
  const token = getStoredAdminToken();
  const supaToken = supabaseTokenGetter ? supabaseTokenGetter() : null;
  const headers = new Headers(base || {});
  if (token) {
    headers.set("X-Admin-Token", token);
  }
  if (supaToken && !headers.has("Authorization")) {
    headers.set("Authorization", `Bearer ${supaToken}`);
  }
  return headers;
}

export async function downloadAuthenticatedFile(url: string, fallbackFilename: string): Promise<void> {
  const res = await fetch(url, { headers: buildAuthHeaders() });
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const errBody = await res.json();
      if (errBody?.detail) {
        detail = typeof errBody.detail === "string" ? errBody.detail : JSON.stringify(errBody.detail);
      }
    } catch {
      detail = (await res.text()) || detail;
    }
    throw new HttpError(res.status, detail);
  }
  const cd = res.headers.get("Content-Disposition") || "";
  const match = cd.match(/filename="?([^";]+)"?/i);
  const filename = match?.[1] || fallbackFilename;
  const blob = await res.blob();
  const objUrl = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = objUrl;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(objUrl);
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = buildAuthHeaders(init?.headers);
  const res = await fetch(url, { ...init, headers });
  if (!res.ok) {
    let detail = `HTTP ${res.status}`;
    try {
      const errBody = await res.json();
      if (errBody?.detail) {
        detail = typeof errBody.detail === "string" ? errBody.detail : JSON.stringify(errBody.detail);
      }
    } catch {
      detail = (await res.text()) || detail;
    }
    throw new HttpError(res.status, detail);
  }
  return (await res.json()) as T;
}

export const api = {
  getDashboard: (kind: CategoryKind, algorithm: AlgorithmName) =>
    request<DashboardResponse>(`/api/dashboard?kind=${kind}&algorithm=${algorithm}`),

  getDataStudioOverview: () =>
    request<DataStudioOverviewResponse>("/api/data-studio/overview"),

  previewUploads: (studentsFile: File | null, openingsFile: File | null) => {
    const fd = new FormData();
    if (studentsFile) fd.append("students_file", studentsFile);
    if (openingsFile) fd.append("openings_file", openingsFile);
    return request<DataPreviewResponse>("/api/data-studio/preview", { method: "POST", body: fd });
  },

  cleanAndLoad: (studentsFile: File | null, openingsFile: File | null) => {
    const fd = new FormData();
    if (studentsFile) fd.append("students_file", studentsFile);
    if (openingsFile) fd.append("openings_file", openingsFile);
    return request<{ status: string; algo_runs_created: number; etl_summary: { stats: DataPreviewResponse["stats"] } }>(
      "/api/data-studio/clean-and-load",
      { method: "POST", body: fd }
    );
  },

  resetSynthetic: () =>
    request<{ status: string; algo_runs_created: number }>("/api/data-studio/reset-synthetic", {
      method: "POST",
    }),

  getOnlinePresets: () =>
    request<{
      presets: { id: string; label: string; description: string; source_url: string }[];
    }>("/api/data-studio/online-presets"),

  loadOnlineDataset: (payload: {
    preset_id?: string | null;
    students_url?: string | null;
    openings_url?: string | null;
    preview_only?: boolean;
  }) =>
    request<{
      status: string;
      source_label: string;
      preview?: DataPreviewResponse;
      algo_runs_created?: number;
      etl_summary?: { stats: DataPreviewResponse["stats"] };
    }>("/api/data-studio/load-online", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  getMatchingGraph: (kind: CategoryKind, algorithm: AlgorithmName) =>
    request<MatchingGraphResponse>(`/api/matching/graph?kind=${kind}&algorithm=${algorithm}`),

  runAlgorithm: (kind: CategoryKind, algorithm: AlgorithmName) =>
    request<MatchingGraphResponse>("/api/matching/run", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, algorithm }),
    }),

  getFordFulkersonTrace: (kind: CategoryKind) =>
    request<FordFulkersonTraceResponse>(`/api/matching/trace?kind=${kind}`),

  getCompare: (kind: CategoryKind) =>
    request<CompareResponse>(`/api/matching/compare?kind=${kind}`),

  getBenchmark: () =>
    request<{ cached: boolean; series: BenchmarkRow[] }>("/api/matching/benchmark"),

  runBenchmark: () =>
    request<{ cached: boolean; series: BenchmarkRow[] }>("/api/matching/benchmark/run", {
      method: "POST",
    }),

  getStudents: (search = "", branch = "") =>
    request<{ students: StudentSummary[] }>(
      `/api/students?search=${encodeURIComponent(search)}&branch=${encodeURIComponent(branch)}`
    ),

  getStudentDetail: (studentId: number) =>
    request<StudentDetailResponse>(`/api/students/${studentId}`),

  getOpenings: (kind: string, algorithm: AlgorithmName) =>
    request<{ openings: OpeningSummary[] }>(
      `/api/openings?kind=${encodeURIComponent(kind)}&algorithm=${algorithm}`
    ),

  getOpeningDetail: (openingId: number, algorithm: AlgorithmName) =>
    request<OpeningDetailResponse>(`/api/openings/${openingId}?algorithm=${algorithm}`),

  getSqlPresets: () =>
    request<{
      queries: { id: string; title: string; sql: string }[];
      schema_objects: { type: string; name: string }[];
    }>("/api/sql/presets"),

  executeSql: (sql: string) =>
    request<{
      columns: string[];
      rows: unknown[][];
      row_count: number;
      truncated: boolean;
      runtime_ms: number;
    }>("/api/sql/execute", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ sql }),
    }),

  getOverrideContext: (kind: CategoryKind, algorithm: AlgorithmName) =>
    request<{
      run: {
        run_id: number;
        algorithm: AlgorithmName;
        kind: CategoryKind;
        matched: number;
        avg_rank: number | null;
        top_choice: number;
        blocking_pairs: number;
      };
      students: {
        student_id: number;
        roll_no: string;
        name: string;
        branch: string;
        cgpa: number;
        backlogs: number;
        current_opening_id: number | null;
        current_org_name: string | null;
        is_manual_override: number | null;
      }[];
      openings: {
        opening_id: number;
        org_name: string;
        kind: CategoryKind;
        title: string | null;
        logo_url?: string | null;
        brand_color?: string | null;
        package_display?: string | null;
        capacity: number;
        min_cgpa: number;
        max_backlogs: number;
        filled: number;
      }[];
    }>(`/api/overrides/context?kind=${kind}&algorithm=${algorithm}`),

  moveOverride: (runId: number, studentId: number, targetOpeningId: number | null) =>
    request<{ status: string; message: string }>("/api/overrides/move", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        run_id: runId,
        student_id: studentId,
        target_opening_id: targetOpeningId,
      }),
    }),

  getExportReportData: (algorithm: AlgorithmName) =>
    request<{
      algorithm: AlgorithmName;
      institution: InstitutionConfig;
      offer_summary: Record<string, number>;
      openings: { opening_id: number; org_name: string; kind: CategoryKind; capacity: number }[];
      summary: {
        total_students: number;
        total_openings: number;
        total_seats: number;
        total_allocations_in_view: number;
      };
      comparison: CompareResponse["algorithms"];
      branch_stats: {
        kind: CategoryKind;
        matched: number;
        branches: { branch: string; students: number; placed: number; placed_pct: number }[];
      }[];
      allocations: {
        run_id?: number;
        student_id?: number;
        roll_no: string;
        name: string;
        branch: string;
        cgpa: number;
        kind: CategoryKind;
        opening_id?: number;
        org_name: string;
        title: string | null;
        pref_rank: number | null;
        is_manual_override: number;
        offer_status: OfferStatus;
      }[];
    }>(`/api/export/report-data?algorithm=${algorithm}`),

  getInstitution: () => request<InstitutionResponse>("/api/institution"),

  updateInstitution: (payload: Omit<InstitutionConfig, "institution_id" | "updated_at">) =>
    request<InstitutionResponse>("/api/institution", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  applyCollegePreset: (payload: {
    preset_id: "engineering_campus" | "autonomous_tech" | "global_coop";
    college_name?: string;
    coordinator_name?: string;
  }) =>
    request<InstitutionResponse>("/api/institution/apply-preset", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  createOpening: (payload: CreateOpeningPayload) =>
    request<{ status: string; opening_id: number; org_name: string; kind: CategoryKind; runs_updated: number }>(
      "/api/openings",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      }
    ),

  updateOpeningCapacity: (openingId: number, capacity: number, rerunMatching = true) =>
    request<{ status: string; opening_id: number; org_name: string; capacity: number; runs_updated: number }>(
      `/api/openings/${openingId}/capacity`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ capacity, rerun_matching: rerunMatching }),
      }
    ),

  updateOfferStatus: (runId: number, studentId: number, offerStatus: OfferStatus) =>
    request<{ status: string; run_id: number; student_id: number; offer_status: OfferStatus }>(
      "/api/overrides/offer-status",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ run_id: runId, student_id: studentId, offer_status: offerStatus }),
      }
    ),

  getPipelineIntelligence: (kind: CategoryKind) =>
    request<PipelineIntelligenceResponse>(`/api/ai/intelligence?kind=${kind}`),

  generateAiBriefing: (kind: CategoryKind, provider: AiProviderChoice = "auto") =>
    request<AiBriefingResponse>("/api/ai/briefing", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, provider }),
    }),

  getRagStatus: () => request<RagStatus>("/api/ai/rag/status"),

  reindexRag: (mode: "auto" | "gemini" | "openai" | "local" = "auto") =>
    request<RagStatus>("/api/ai/rag/reindex", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode }),
    }),

  searchRag: (query: string, topK = 8, namespace?: RagNamespace | null) =>
    request<RagSearchResponse>("/api/ai/rag/search", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ query, top_k: topK, namespace: namespace || null, prefer_neural: true }),
    }),

  sendAiChat: (payload: {
    messages: { role: "user" | "assistant"; content: string }[];
    kind: CategoryKind;
    provider: AiProviderChoice;
    top_k?: number;
    namespace?: RagNamespace | null;
  }) =>
    request<AiChatResponse>("/api/ai/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  promoteWaitlist: (kind: CategoryKind, algorithm: AlgorithmName) =>
    request<WaitlistPromoteResponse>("/api/overrides/promote-waitlist", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ kind, algorithm }),
    }),

  getSecurityStatus: () => request<SecurityStatus>("/api/security/status"),

  enableOfficerLock: async (pin: string) => {
    const res = await request<SecurityStatus & { status: string; token: string }>(
      "/api/security/enable-lock",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin }),
      }
    );
    setStoredAdminToken(res.token);
    return res;
  },

  unlockOfficer: async (pin: string) => {
    const res = await request<SecurityStatus & { status: string; token: string }>(
      "/api/security/unlock",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ pin }),
      }
    );
    setStoredAdminToken(res.token);
    return res;
  },

  lockOfficer: async () => {
    const res = await request<SecurityStatus & { status: string }>("/api/security/lock", {
      method: "POST",
    });
    setStoredAdminToken(null);
    return res;
  },

  disableOfficerLock: async () => {
    const res = await request<SecurityStatus & { status: string }>("/api/security/disable-lock", {
      method: "POST",
    });
    setStoredAdminToken(null);
    return res;
  },

  getAuditLog: () => request<AuditLogResponse>("/api/security/audit-log"),

  getReadiness: () => request<ReadinessResponse>("/api/security/readiness"),

  requestHrVerification: (companyName: string) =>
    request<{ status: string; profile: Record<string, unknown> }>("/api/career/request-hr", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ company_name: companyName }),
    }),

  analyzeResume: (role: string, file: File | null, includeAi = false, jobDescription = "", resumeId = "") => {
    const fd = new FormData();
    fd.append("role", role);
    fd.append("include_ai", includeAi ? "true" : "false");
    if (jobDescription.trim()) fd.append("job_description", jobDescription.trim());
    if (resumeId.trim()) fd.append("resume_id", resumeId.trim());
    if (file) fd.append("resume", file);
    return request<{
      score: number;
      is_estimate: boolean;
      disclaimer?: string;
      estimated_without_jd?: boolean;
      analyzed_from_saved_resume?: boolean;
      jobs_analyzed: number;
      attribution: { source: string; url: string };
      file_meta?: { file_name: string; ext: string; size_bytes: number; page_count: number; truncated: boolean };
      breakdown?: Record<string, { score: number | null; weight: number; evidence: string[] }>;
      improvement_plan?: {
        current_score: number;
        projected_score: number;
        potential_gain: number;
        high_count: number;
        medium_count: number;
        items: {
          id: string;
          category: "format" | "keywords" | "impact" | "role_match";
          priority: "high" | "medium" | "low";
          title: string;
          evidence: string;
          action: string;
          template: string;
          estimated_gain: number;
        }[];
      };
      checks: { label: string; passed: boolean; fix: string; evidence?: string }[];
      have: string[];
      gaps: { skill: string; percent: number; count?: number; sample_size?: number }[];
      jd_match?: { matched_skills: string[]; missing_skills: string[]; matched_terms: string[]; missing_terms: string[]; jd_skill_count: number } | null;
      bullet_rewrites?: { original: string; issue: string; rewrite: string; source: string; note: string }[];
      jobs: { title: string; company: string; url: string }[];
      review: string | null;
      ai_note: string | null;
      analysis_id?: string | null;
      saved_to_history?: boolean;
    }>("/api/career/analyze", { method: "POST", body: fd });
  },

  getAtsHistory: () =>
    request<{
      history: {
        id: string; file_name: string; target_role: string; jd_provided: boolean;
        total_score: number; format_score: number; keywords_score: number;
        impact_score: number; role_match_score: number | null; jobs_analyzed: number;
        ai_used: boolean; created_at: string;
      }[];
    }>("/api/career/ats/history"),

  adminListUsers: (role = "", hrStatus = "") =>
    request<{
      users: {
        id: string;
        role: "student" | "hr" | "trainer" | "coordinator" | "placement_officer" | "professor" | "principal" | "admin";
        hr_status: "none" | "pending" | "verified" | "rejected";
        full_name: string;
        company_name: string;
        headline: string;
        created_at: string;
      }[];
    }>(`/api/admin/users?role=${encodeURIComponent(role)}&hr_status=${encodeURIComponent(hrStatus)}`),

  adminSetUserRole: (
    userId: string,
    role: "student" | "hr" | "trainer" | "coordinator" | "placement_officer" | "professor" | "principal" | "admin",
    hrStatus?: "none" | "pending" | "verified" | "rejected"
  ) =>
    request<{ status: string; profile: Record<string, unknown> }>(
      `/api/admin/users/${encodeURIComponent(userId)}/role`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ role, hr_status: hrStatus ?? null }),
      }
    ),

  adminGetCareerAuditLog: () =>
    request<{
      logs: {
        id: number;
        actor_id: string | null;
        actor_role: string;
        action: string;
        entity_type: string;
        entity_id: string | null;
        detail: Record<string, unknown>;
        created_at: string;
      }[];
    }>("/api/admin/audit-log"),

  // Phase 2: Student Profile & Private Resumes
  getFullProfile: () =>
    request<{
      profile: {
        id: string;
        email: string | null;
        role: "student" | "hr" | "admin";
        hr_status: "none" | "pending" | "verified" | "rejected";
        full_name: string;
        headline: string;
        portfolio_url: string;
        github_url: string;
        email_visible: boolean;
        ai_consent: boolean;
        ai_consent_at: string | null;
      };
      career_profile: {
        user_id: string;
        branch: string;
        degree: string;
        grad_year: number | null;
        cgpa: number | null;
        bio: string;
        location: string;
        linkedin_url: string;
        instagram_url: string;
        leetcode_username: string;
        contact_email: string;
        contact_phone: string;
        leetcode_stats_json: {
          username: string;
          profile_url: string;
          total_solved: number;
          easy: number;
          medium: number;
          hard: number;
          ranking: number | null;
          contest_rating: number | null;
          contest_attended: number;
          languages: { language: string; solved: number }[];
          recent_accepted: { title: string; url: string; timestamp: string | null }[];
          source: string;
          fetched_at: string;
        } | null;
        open_to_hr_contact: boolean;
      };
      educations: {
        id: string; institution: string; degree: string; field_of_study: string;
        start_year: number | null; end_year: number | null; grade: string; highlights: string;
      }[];
      skills: { id: string; skill_name: string; proficiency: "beginner" | "intermediate" | "advanced"; source: "manual" | "resume" }[];
      projects: { id: string; title: string; description: string; tech_stack: string[]; repo_url: string; live_url: string }[];
      certificates: { id: string; title: string; issuer: string; issued_date: string | null; credential_url: string }[];
      resumes: { id: string; version: number; file_name: string; mime_type: string; size_bytes: number; sha256: string; is_active: boolean; created_at: string }[];
    }>("/api/career/profile"),

  updateFullProfile: (payload: Record<string, unknown>) =>
    request<{ status: string }>("/api/career/profile", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  addEducation: (payload: Record<string, unknown>) =>
    request<{ item: Record<string, unknown> }>("/api/career/profile/educations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  deleteEducation: (id: string) =>
    request<{ status: string }>(`/api/career/profile/educations/${encodeURIComponent(id)}`, { method: "DELETE" }),

  addProfileSkill: (payload: { skill_name: string; proficiency: string; source?: string }) =>
    request<{ item: Record<string, unknown> }>("/api/career/profile/skills", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  deleteProfileSkill: (id: string) =>
    request<{ status: string }>(`/api/career/profile/skills/${encodeURIComponent(id)}`, { method: "DELETE" }),

  addProject: (payload: Record<string, unknown>) =>
    request<{ item: Record<string, unknown> }>("/api/career/profile/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  deleteProject: (id: string) =>
    request<{ status: string }>(`/api/career/profile/projects/${encodeURIComponent(id)}`, { method: "DELETE" }),

  addCertificate: (payload: Record<string, unknown>) =>
    request<{ item: Record<string, unknown> }>("/api/career/profile/certificates", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  deleteCertificate: (id: string) =>
    request<{ status: string }>(`/api/career/profile/certificates/${encodeURIComponent(id)}`, { method: "DELETE" }),

  uploadResume: (file: File) => {
    const fd = new FormData();
    fd.append("resume", file);
    return request<{ status: string; resume: Record<string, unknown>; truncated: boolean }>("/api/career/resumes", {
      method: "POST",
      body: fd,
    });
  },
  getResumeDownloadUrl: (id: string) =>
    request<{ url: string; file_name: string; expires_in: number }>(`/api/career/resumes/${encodeURIComponent(id)}/download`),
  activateResume: (id: string) =>
    request<{ status: string }>(`/api/career/resumes/${encodeURIComponent(id)}/activate`, { method: "POST" }),
  deleteResume: (id: string) =>
    request<{ status: string }>(`/api/career/resumes/${encodeURIComponent(id)}`, { method: "DELETE" }),
  deleteMyData: (confirm: string) =>
    request<{ status: string; message: string }>("/api/career/profile/me", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ confirm }),
    }),

  // Phase 4: Skill Gaps & Weekly Learning Roadmap
  getSkillGaps: (role: string) =>
    request<{
      target_role: string;
      sample_size: number;
      remotive_count: number;
      jobicy_count?: number;
      arbeitnow_count?: number;
      source_counts?: Record<string, number>;
      india_jobs_count: number;
      india_source_status: string;
      esco_related_terms: string[];
      have: string[];
      gaps: {
        skill: string; demand_count: number; demand_pct: number; sample_size: number;
        in_onet_core: boolean;
        resource: { title: string; provider: string; url: string; is_free: boolean; link_verified_at: string };
      }[];
      attributions: { name: string; license: string; text: string; url: string }[];
    }>(`/api/career/gaps?role=${encodeURIComponent(role)}`),

  createRoadmap: (targetRole: string, weeks = 6) =>
    request<{ roadmap: Record<string, unknown> }>("/api/career/roadmap", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ target_role: targetRole, weeks }),
    }),

  listRoadmaps: () =>
    request<{
      roadmaps: {
        id: string; target_role: string; sample_size: number; progress_pct: number; created_at: string;
        tasks: {
          id: string; week_no: number; skill: string; title: string; resource_url: string;
          resource_provider: string; is_free: boolean; status: "todo" | "in_progress" | "done";
        }[];
      }[];
    }>("/api/career/roadmap"),

  updateRoadmapTask: (taskId: string, status: "todo" | "in_progress" | "done") =>
    request<{ task: Record<string, unknown> }>(`/api/career/roadmap/tasks/${encodeURIComponent(taskId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    }),

  deleteRoadmap: (roadmapId: string) =>
    request<{ status: string }>(`/api/career/roadmap/${encodeURIComponent(roadmapId)}`, { method: "DELETE" }),

  // Phase 5: GitHub & Portfolio Review
  reviewGithubRepo: (url: string, includeAi = false) =>
    request<{
      review_type: "github" | "portfolio";
      target_url: string;
      score: number | null;
      summary: Record<string, unknown>;
      findings: { label: string; passed: boolean; fix: string }[];
      ai_feedback: string | null;
      saved: boolean;
    }>("/api/career/review/github", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url, include_ai: includeAi }),
    }),

  reviewPortfolioSite: (url: string, includeAi = false) =>
    request<{
      review_type: "github" | "portfolio";
      target_url: string;
      score: number | null;
      summary: Record<string, unknown>;
      findings: { label: string; passed: boolean; fix: string }[];
      ai_feedback: string | null;
      saved: boolean;
    }>("/api/career/review/portfolio", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url, include_ai: includeAi }),
    }),

  listPortfolioReviews: () =>
    request<{
      reviews: {
        id: string; review_type: "github" | "portfolio"; target_url: string;
        score: number | null; created_at: string;
      }[];
    }>("/api/career/reviews"),

  // Phase 6: Job Board & HR Workspace
  listOpenJobs: () =>
    request<{
      jobs: {
        id: string; company_name: string; title: string; description: string;
        location: string; work_mode: string; salary_range: string;
        required_skills: string[]; min_cgpa: number | null; is_demo: boolean; status: string;
        my_application?: { id: string; status: string; match_score: number } | null;
      }[];
      decision_policy: string;
    }>("/api/career/jobs"),

  applyToJob: (jobId: string, coverNote = "", resumeId?: string) =>
    request<{ application: Record<string, unknown> }>(`/api/career/jobs/${encodeURIComponent(jobId)}/apply`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ cover_note: coverNote, resume_id: resumeId ?? null }),
    }),

  listMyApplications: () =>
    request<{
      applications: {
        id: string; job_id: string; status: string; match_score: number;
        opted_in_at: string;
        job_postings?: { title: string; company_name: string; location: string; work_mode: string; is_demo: boolean };
      }[];
    }>("/api/career/applications/me"),

  withdrawApplication: (appId: string) =>
    request<{ application: Record<string, unknown> }>(`/api/career/applications/${encodeURIComponent(appId)}/withdraw`, { method: "POST" }),

  hrListJobs: () =>
    request<{
      jobs: {
        id: string; company_name: string; title: string; description: string;
        location: string; work_mode: string; salary_range: string;
        required_skills: string[]; min_cgpa: number | null; is_demo: boolean; status: string;
      }[];
    }>("/api/hr/jobs"),

  hrCreateJob: (payload: Record<string, unknown>) =>
    request<{ job: Record<string, unknown> }>("/api/hr/jobs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  hrListApplicants: (jobId: string, status = "") =>
    request<{
      applicants: {
        id: string; student_id: string; status: string; match_score: number;
        match_reasons_json: { criterion: string; points: number; max_points: number; detail: string }[];
        private_notes: { id: string; note: string; created_at: string }[];
      }[];
    }>(`/api/hr/jobs/${encodeURIComponent(jobId)}/applicants?status=${encodeURIComponent(status)}`),

  hrUpdateAppStatus: (appId: string, status: string) =>
    request<{ application: Record<string, unknown> }>(`/api/hr/applications/${encodeURIComponent(appId)}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    }),

  hrAddNote: (appId: string, note: string) =>
    request<{ note: Record<string, unknown> }>(`/api/hr/applications/${encodeURIComponent(appId)}/notes`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ note }),
    }),

  // Phase 7: Messaging, Attachments, Blocks, Reports, Interviews (.ics), Notifications
  getUnreadCounts: () =>
    request<{ total_unread: number; by_sender: Record<string, number> }>("/api/career/messages/unread"),

  sendMessage: (
    recipientId: string,
    body: string,
    attachment?: { attachment_path: string; attachment_name: string; attachment_mime: string; attachment_size: number }
  ) =>
    request<{ message: Record<string, unknown> }>("/api/career/messages/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ recipient_id: recipientId, body, ...(attachment ?? {}) }),
    }),

  markMessagesRead: (peerId: string) =>
    request<{ status: string }>("/api/career/messages/mark-read", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ peer_id: peerId }),
    }),

  uploadChatAttachment: (file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return request<{ attachment_path: string; attachment_name: string; attachment_mime: string; attachment_size: number }>(
      "/api/career/messages/attachments",
      { method: "POST", body: fd }
    );
  },

  signChatAttachment: (path: string) =>
    request<{ url: string; expires_in: number }>(`/api/career/messages/attachments/sign?path=${encodeURIComponent(path)}`),

  listBlocks: () => request<{ blocks: { blocked_id: string; created_at: string }[] }>("/api/career/blocks"),
  blockUser: (blockedId: string) =>
    request<{ status: string }>("/api/career/blocks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ blocked_id: blockedId }),
    }),
  unblockUser: (blockedId: string) =>
    request<{ status: string }>(`/api/career/blocks/${encodeURIComponent(blockedId)}`, { method: "DELETE" }),

  reportAbuse: (reportedUserId: string, reason: string, messageId?: number) =>
    request<{ report: Record<string, unknown> }>("/api/career/reports", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reported_user_id: reportedUserId, reason, message_id: messageId ?? null }),
    }),

  scheduleInterview: (payload: Record<string, unknown>) =>
    request<{ interview: Record<string, unknown> }>("/api/career/interviews", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  listInterviews: () =>
    request<{
      interviews: {
        id: string; title: string; starts_at: string; ends_at: string;
        timezone: string; meeting_mode: string; meeting_ref: string; status: string;
      }[];
    }>("/api/career/interviews"),

  downloadInterviewIcs: async (interviewId: string) => {
    const supaToken = supabaseTokenGetter ? supabaseTokenGetter() : null;
    const headers: Record<string, string> = {};
    if (supaToken) headers.Authorization = `Bearer ${supaToken}`;
    const res = await fetch(`/api/career/interviews/${encodeURIComponent(interviewId)}/ics`, { headers });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `allociq-interview-${interviewId.slice(0, 8)}.ics`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  listNotifications: () =>
    request<{
      notifications: { id: string; kind: string; title: string; body: string; read_at: string | null; created_at: string }[];
      unread: number;
    }>("/api/career/notifications"),

  getPublicRemoteJobs: (role = "software developer") =>
    request<{
      jobs: { title: string; company: string; location?: string; salary?: string; source?: string; url: string }[];
      total_pool_size?: number;
      source_counts?: Record<string, number>;
      attribution: { name: string; license: string; text: string; url: string };
    }>(`/api/public/remote-jobs?role=${encodeURIComponent(role)}`),

  getPublicLiveJobs: (params: { role?: string; source?: string; remoteOnly?: boolean; limit?: number } = {}) => {
    const qs = new URLSearchParams();
    if (params.role?.trim()) qs.set("role", params.role.trim());
    if (params.source?.trim()) qs.set("source", params.source.trim());
    if (params.remoteOnly) qs.set("remote_only", "true");
    qs.set("limit", String(params.limit ?? 24));
    return request<{
      jobs: {
        title: string;
        company: string;
        company_logo: string;
        location: string;
        remote: boolean;
        salary: string;
        tags: string[];
        source: string;
        url: string;
        description_excerpt: string;
      }[];
      matched_count: number;
      total_pool_size: number;
      source_counts: Record<string, number>;
      attributions: { name: string; license: string; text: string; url: string }[];
    }>(`/api/public/live-jobs?${qs.toString()}`);
  },

  addSkillsBulk: (skills: string[], source: "manual" | "resume" = "resume") =>
    request<{ added: number }>("/api/career/profile/skills/bulk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ skills, source }),
    }),

  deletePortfolioReview: (reviewId: string) =>
    request<{ status: string }>(`/api/career/reviews/${encodeURIComponent(reviewId)}`, { method: "DELETE" }),

  hrUpdateJobStatus: (jobId: string, status: "draft" | "open" | "closed") =>
    request<{ job: Record<string, unknown> }>(`/api/hr/jobs/${encodeURIComponent(jobId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    }),

  hrGetCandidateProfile: (appId: string) =>
    request<{
      application_id: string;
      student_id: string;
      candidate_ref: string;
      status: string;
      match_score: number;
      cover_note: string;
      career_profile: { branch?: string; degree?: string; grad_year?: number | null; cgpa?: number | null; bio?: string; location?: string };
      connected_accounts: {
        contact_email: string;
        contact_phone: string;
        linkedin_url: string;
        instagram_url: string;
        leetcode_username: string;
        leetcode_url: string;
        leetcode_stats: {
          username: string; profile_url: string; total_solved: number;
          easy: number; medium: number; hard: number; ranking: number | null;
          contest_rating: number | null; contest_attended: number;
          languages: { language: string; solved: number }[];
          recent_accepted: { title: string; url: string; timestamp: string | null }[];
          fetched_at: string;
        } | null;
        github_url: string;
        portfolio_url: string;
      };
      skills: { skill_name: string; proficiency: string }[];
      projects: { title: string; description: string; tech_stack: string[]; repo_url: string; live_url: string }[];
      certificates: { title: string; issuer: string; issued_date: string | null }[];
      resume_download_url: string | null;
      resume_file_name: string | null;
    }>(`/api/hr/applications/${encodeURIComponent(appId)}/profile`),

  // Phase 10: Connected accounts (LeetCode live stats, HR email) & Assessments
  refreshMyLeetcode: () =>
    request<{
      stats: {
        username: string; profile_url: string; total_solved: number;
        easy: number; medium: number; hard: number; ranking: number | null;
        contest_rating: number | null; contest_attended: number;
        languages: { language: string; solved: number }[];
        recent_accepted: { title: string; url: string; timestamp: string | null }[];
        source: string; fetched_at: string; cached?: boolean;
      };
    }>("/api/career/profile/leetcode/refresh", { method: "POST" }),

  hrFetchCandidateLeetcode: (appId: string) =>
    request<{
      stats: {
        username: string; profile_url: string; total_solved: number;
        easy: number; medium: number; hard: number; ranking: number | null;
        contest_rating: number | null; contest_attended: number;
        languages: { language: string; solved: number }[];
        recent_accepted: { title: string; url: string; timestamp: string | null }[];
        source: string; fetched_at: string; cached?: boolean;
      };
    }>(`/api/hr/applications/${encodeURIComponent(appId)}/leetcode`),

  hrEmailCandidate: (appId: string, subject: string, body: string) =>
    request<{
      email_sent: boolean;
      provider_status: string;
      in_app_notified: boolean;
      to_email: string | null;
      mailto_url: string | null;
    }>(`/api/hr/applications/${encodeURIComponent(appId)}/email`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ subject, body }),
    }),

  hrListAssessments: () =>
    request<{
      assessments: {
        id: string; job_id: string | null; title: string; description: string;
        duration_minutes: number; pass_score: number; status: "draft" | "open" | "closed"; created_at: string;
      }[];
    }>("/api/hr/assessments"),

  hrCreateAssessment: (payload: {
    title: string;
    description: string;
    job_id?: string | null;
    duration_minutes: number;
    pass_score: number;
    status: "draft" | "open" | "closed";
    questions: {
      kind: "mcq" | "coding" | "short_answer";
      prompt: string;
      options: string[];
      correct_option_index: number | null;
      starter_code: string;
      language: "python" | "javascript" | "cpp" | "java" | "sql" | "text";
      external_url: string;
      rubric: string;
      points: number;
    }[];
  }) =>
    request<{ assessment: { id: string; title: string }; question_count: number }>("/api/hr/assessments", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),

  hrUpdateAssessmentStatus: (assessmentId: string, status: "draft" | "open" | "closed") =>
    request<{ assessment: Record<string, unknown> }>(`/api/hr/assessments/${encodeURIComponent(assessmentId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    }),

  hrAssignAssessment: (assessmentId: string, studentId: string, applicationId?: string) =>
    request<{ assignment: Record<string, unknown> }>(`/api/hr/assessments/${encodeURIComponent(assessmentId)}/assign`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ student_id: studentId, application_id: applicationId ?? null }),
    }),

  hrListSubmissions: (assessmentId: string) =>
    request<{
      questions: {
        id: string; order_no: number; kind: "mcq" | "coding" | "short_answer";
        prompt: string; options_json: string[]; starter_code: string; language: string;
        external_url: string; points: number; correct_option_index: number | null; rubric: string;
      }[];
      submissions: {
        id: string; student_id: string; answers_json: Record<string, string>;
        auto_score: number; manual_score: number | null; total_score: number;
        hr_feedback: string; status: "submitted" | "graded"; submitted_at: string; graded_at: string | null;
      }[];
      assignments: { id: string; student_id: string; status: string }[];
    }>(`/api/hr/assessments/${encodeURIComponent(assessmentId)}/submissions`),

  hrGradeSubmission: (submissionId: string, manualScore: number, hrFeedback: string) =>
    request<{ submission: Record<string, unknown> }>(`/api/hr/submissions/${encodeURIComponent(submissionId)}/grade`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ manual_score: manualScore, hr_feedback: hrFeedback }),
    }),

  listMyAssessments: () =>
    request<{
      assignments: {
        id: string; assessment_id: string; status: string; due_at: string | null; created_at: string;
        assessments: { id: string; title: string; description: string; duration_minutes: number; pass_score: number; status: string };
        submission: {
          id: string; auto_score: number; manual_score: number | null; total_score: number;
          hr_feedback: string; status: "submitted" | "graded"; submitted_at: string;
        } | null;
      }[];
    }>("/api/career/assessments"),

  takeAssessment: (assessmentId: string) =>
    request<{
      assessment: { id: string; title: string; description: string; duration_minutes: number; pass_score: number; status: string };
      questions: {
        id: string; order_no: number; kind: "mcq" | "coding" | "short_answer";
        prompt: string; options_json: string[]; starter_code: string; language: string;
        external_url: string; points: number;
      }[];
    }>(`/api/career/assessments/${encodeURIComponent(assessmentId)}/take`),

  submitAssessment: (assessmentId: string, answers: Record<string, string>) =>
    request<{ submission: { id: string; auto_score: number; total_score: number; status: string } }>(
      `/api/career/assessments/${encodeURIComponent(assessmentId)}/submit`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ answers }),
      }
    ),

  // Phase 11: LinkedIn PDF/text audit (zero scraping), HR Live Candidate Scan, and Call Notify
  auditLinkedinProfile: (params: {
    role: string;
    linkedinUrl?: string;
    profileText?: string;
    profilePdf?: File | null;
  }) => {
    const fd = new FormData();
    fd.append("role", params.role);
    if (params.linkedinUrl?.trim()) fd.append("linkedin_url", params.linkedinUrl.trim());
    if (params.profileText?.trim()) fd.append("profile_text", params.profileText.trim());
    if (params.profilePdf) fd.append("profile_pdf", params.profilePdf);
    return request<{
      score: number;
      is_estimate: boolean;
      source_mode: string;
      disclaimer: string;
      url_check: { status: string; url: string; slug: string; is_custom_slug: boolean; note: string; improvement_tips: string[] };
      word_count: number;
      skills_found: string[];
      missing_keywords: string[];
      checks: { label: string; passed: boolean; fix: string }[];
      improvement_areas: { priority: string; title: string; action: string }[];
    }>("/api/career/linkedin/audit", { method: "POST", body: fd });
  },

  hrLiveScanCandidate: (appId: string) =>
    request<{
      scanned_at: string;
      is_estimate: boolean;
      decision_policy: string;
      overall_estimate: number | null;
      signals_active: number;
      signals_total: number;
      resume: {
        status: string;
        score: number | null;
        note?: string;
        breakdown?: Record<string, { score: number | null; weight: number; evidence: string[] }>;
        matched_skills?: string[];
        missing_skills?: string[];
        improvement_plan?: {
          current_score: number;
          projected_score: number;
          potential_gain: number;
          high_count: number;
          medium_count: number;
          items: { id: string; category: string; priority: string; title: string; evidence: string; action: string; template: string; estimated_gain: number }[];
        };
      };
      linkedin: { status: string; url: string; slug: string; is_custom_slug: boolean; note: string; improvement_tips: string[] };
      github: {
        status: string;
        score: number | null;
        profile_url?: string;
        target_url?: string;
        username?: string;
        public_repos?: number;
        followers?: number;
        total_stars?: number;
        top_languages?: string[];
        top_repos?: { name: string; url: string; language: string; stars: number; description: string }[];
        findings?: { label: string; passed: boolean; fix: string }[];
        summary?: Record<string, unknown>;
        error?: string;
        note?: string;
      };
      portfolio: {
        status: string;
        score: number | null;
        target_url?: string;
        findings?: { label: string; passed: boolean; fix: string }[];
        summary?: { scores?: Record<string, number | null>; broken_links?: { url: string; status: string | number; reason: string }[]; psi_note?: string | null; html_error?: string | null };
        error?: string;
        note?: string;
      };
      leetcode: {
        status: string;
        stats?: {
          username: string; profile_url: string; total_solved: number;
          easy: number; medium: number; hard: number; ranking: number | null;
          contest_rating: number | null; contest_attended: number;
          languages: { language: string; solved: number }[];
          recent_accepted: { title: string; url: string; timestamp: string | null }[];
          source: string; fetched_at: string; cached?: boolean;
        };
        error?: string;
        note?: string;
      };
      improvement_areas: { source: string; priority: string; issue: string; detail: string }[];
    }>(`/api/hr/applications/${encodeURIComponent(appId)}/scan`, { method: "POST" }),

  hrNotifyCandidateCall: (appId: string, mode: "webrtc" | "jitsi", jitsiUrl = "") =>
    request<{ notified: boolean; student_id: string }>(`/api/hr/applications/${encodeURIComponent(appId)}/call-notify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode, jitsi_url: jitsiUrl }),
    }),

  hrExportApplicantsCsv: async (jobId: string, status = "") => {
    const supaToken = supabaseTokenGetter ? supabaseTokenGetter() : null;
    const headers: Record<string, string> = {};
    if (supaToken) headers.Authorization = `Bearer ${supaToken}`;
    const res = await fetch(`/api/hr/jobs/${encodeURIComponent(jobId)}/applicants/csv?status=${encodeURIComponent(status)}`, { headers });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `applicants-${jobId.slice(0, 8)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  adminListReports: () =>
    request<{
      reports: {
        id: string; reporter_id: string; reported_user_id: string;
        message_id: number | null; reason: string; status: "open" | "reviewed" | "resolved"; created_at: string;
      }[];
    }>("/api/admin/reports"),

  adminUpdateReport: (reportId: string, status: "open" | "reviewed" | "resolved") =>
    request<{ report: Record<string, unknown> }>(`/api/admin/reports/${encodeURIComponent(reportId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    }),

  updateInterviewStatus: (interviewId: string, status: "scheduled" | "rescheduled" | "cancelled" | "completed") =>
    request<{ interview: Record<string, unknown> }>(`/api/career/interviews/${encodeURIComponent(interviewId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    }),

  markAllNotificationsRead: () =>
    request<{ status: string }>("/api/career/notifications/read-all", { method: "POST" }),

  // Phase 13 — Problem 14.008: Interview Experience Repository & RAG Assistant
  listExperiences: (params: { company?: string; role?: string; difficulty?: string; q?: string; technology?: string; topic?: string; round_type?: string } = {}) => {
    const qs = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => { if (v?.trim()) qs.set(k, v.trim()); });
    return request<{
      experiences: {
        id: string; company_name: string; role_title: string; department: string; batch_year: number | null;
        rounds_json: { round_name: string; round_type: string; summary: string }[];
        topics: string[]; technologies: string[]; technical_questions: string[]; hr_questions: string[];
        difficulty: "easy" | "medium" | "hard"; outcome: string; prep_tips: string; overall_experience: string;
        is_demo: boolean; created_at: string;
      }[];
      count: number;
    }>(`/api/experiences?${qs.toString()}`);
  },
  listMyExperiences: () =>
    request<{
      experiences: { id: string; company_name: string; role_title: string; difficulty: string; outcome: string; status: string; created_at: string }[];
    }>("/api/experiences/mine"),
  submitExperience: (payload: Record<string, unknown>) =>
    request<{ experience: Record<string, unknown>; message: string }>("/api/experiences", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  deleteExperience: (id: string) =>
    request<{ status: string }>(`/api/experiences/${encodeURIComponent(id)}`, { method: "DELETE" }),
  askExperienceRepo: (question: string, company = "", role = "", includeAi = false) =>
    request<{
      answer: string;
      sources: { id: string; company_name: string; role_title: string; difficulty: string; outcome: string; is_demo: boolean; relevance_score: number }[];
      relevant_questions: string[];
      topic_guidance: { topic: string; mentions: number; advice: string }[];
      ai_used: boolean;
      insufficient_data?: boolean;
      retrieval_method?: string;
    }>("/api/experiences/ask", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question, company, role, include_ai: includeAi }),
    }),
  practiceExperienceAnswer: (payload: { question: string; answer_text: string; topic?: string; company?: string; role?: string; difficulty?: string }) =>
    request<{
      score: number;
      competencies: Record<string, number>;
      bars_evidence: Record<string, { level: number; label: string; anchor: string; evidence_quote: string }>;
      strengths: string[];
      gaps: string[];
      feedback_text: string;
      should_probe: boolean;
      probe_focus: string;
    }>("/api/experiences/practice-eval", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  staffListExperiences: (status = "") =>
    request<{
      experiences: {
        id: string; company_name: string; role_title: string; department: string; batch_year: number | null;
        difficulty: string; outcome: string; status: string; topics: string[]; technologies: string[];
        technical_questions: string[]; hr_questions: string[]; is_demo: boolean; created_at: string;
      }[];
    }>(`/api/staff/experiences?status=${encodeURIComponent(status)}`),
  staffUpdateExperienceStatus: (id: string, status: "pending" | "verified" | "rejected") =>
    request<{ experience: Record<string, unknown> }>(`/api/staff/experiences/${encodeURIComponent(id)}/status`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    }),
  staffExperienceReports: () =>
    request<{
      total: number;
      by_status: Record<string, number>;
      by_difficulty: Record<string, number>;
      by_company: { company: string; total: number; verified: number; selected: number; selection_rate_pct: number; modal_difficulty: string }[];
      by_role: { role: string; total: number; selected: number; selection_rate_pct: number }[];
      top_technologies: { name: string; count: number }[];
      top_topics: { name: string; count: number }[];
    }>("/api/staff/experiences/reports"),
  staffExportExperiencesCsv: async () => {
    const supaToken = supabaseTokenGetter ? supabaseTokenGetter() : null;
    const headers: Record<string, string> = {};
    if (supaToken) headers.Authorization = `Bearer ${supaToken}`;
    const res = await fetch("/api/staff/experiences/export.csv", { headers });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "interview-experiences-report.csv";
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },

  // Phase 13 — Problem 14.009: Adaptive AI Interview & Evaluation Platform
  listAiInterviewConfigs: () =>
    request<{
      configs: {
        id: string; company_name: string; role_title: string; company_profile: string; job_description: string;
        required_skills: string[]; knowledge_areas: string[]; target_department: string;
        duration_minutes: number; question_count: number; shortlist_cutoff: number; status: string; is_demo: boolean;
      }[];
    }>("/api/ai-interview/configs"),
  staffCreateAiConfig: (payload: Record<string, unknown>) =>
    request<{ config: { id: string; role_title: string } }>("/api/staff/ai-interview/configs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  staffUpdateAiConfig: (cfgId: string, payload: { status?: string; shortlist_cutoff?: number }) =>
    request<{ config: Record<string, unknown> }>(`/api/staff/ai-interview/configs/${encodeURIComponent(cfgId)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  startAiInterview: (payload: { config_id: string; department: string; mode: string; identity_verified: boolean; identity_hash: string }) =>
    request<{
      session: { id: string; config_id: string; current_theta: number; current_difficulty: string; status: string; integrity_score: number; expires_at: string };
      config: { id: string; company_name: string; role_title: string; duration_minutes: number; question_count: number; shortlist_cutoff: number };
      current_turn: { id: string; turn_no: number; is_followup: boolean; difficulty: string; topic: string; question_text: string };
    }>("/api/ai-interview/sessions/start", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  listMyAiSessions: () =>
    request<{
      sessions: {
        id: string; config_id: string; department: string; current_theta: number; current_difficulty: string;
        status: string; overall_score: number | null; integrity_score: number; shortlisted: boolean;
        started_at: string; completed_at: string | null;
        ai_interview_configs?: { company_name: string; role_title: string; duration_minutes: number; shortlist_cutoff: number };
      }[];
    }>("/api/ai-interview/sessions/mine"),
  getAiSession: (sessionId: string) =>
    request<{
      session: {
        id: string; config_id: string; department: string; current_theta: number; current_difficulty: string;
        status: string; overall_score: number | null; integrity_score: number; shortlisted: boolean;
        tab_switch_count: number; blur_count: number; paste_count: number; fullscreen_exit_count: number;
        competency_scores_json: Record<string, number>;
        report_json: {
          overall_score?: number; competency_scores?: Record<string, number>;
          bars_summary?: Record<string, { level: number; label: string; anchor: string }>;
          turns_answered?: number;
          followups_triggered?: number; final_theta?: number; peak_difficulty?: string; integrity_score?: number;
          shortlisted?: boolean; strengths?: string[]; gaps?: string[]; advice?: string[];
          trajectory?: { turn: number; topic: string; difficulty: string; score: number; theta: number; is_followup: boolean }[];
        };
        expires_at: string;
      };
      config: { id: string; company_name: string; role_title: string; duration_minutes: number; question_count: number; shortlist_cutoff: number };
      turns: {
        id: string; turn_no: number; is_followup: boolean; difficulty: string; topic: string;
        question_text: string; answer_text: string; transcript_source: string; theta_after: number | null;
        score: number | null; competency_scores_json: Record<string, number>; feedback_text: string;
        model_answer?: string; strengths_json: string[]; gaps_json: string[];
      }[];
      events?: { id: number; event_type: string; detail: Record<string, unknown>; created_at: string }[];
    }>(`/api/ai-interview/sessions/${encodeURIComponent(sessionId)}`),
  submitAiAnswer: (sessionId: string, payload: { turn_id: string; answer_text: string; transcript_source: "text" | "voice"; include_ai?: boolean }) =>
    request<{
      completed: boolean;
      evaluated_turn: {
        id: string; turn_no: number; is_followup: boolean; difficulty: string; topic: string;
        question_text: string; answer_text: string; score: number; theta_after: number;
        competency_scores_json: Record<string, number>; feedback_text: string; model_answer?: string;
        bars_evidence?: Record<string, { level: number; label: string; anchor: string; evidence_quote: string }>;
        strengths_json: string[]; gaps_json: string[];
      };
      next_turn: { id: string; turn_no: number; is_followup: boolean; difficulty: string; topic: string; question_text: string } | null;
      session: { id: string; current_theta: number; current_difficulty: string; status: string; integrity_score: number };
      report: Record<string, unknown> | null;
    }>(`/api/ai-interview/sessions/${encodeURIComponent(sessionId)}/answer`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  logAiIntegrityEvent: (sessionId: string, eventType: string, detail: Record<string, unknown> = {}) =>
    request<{ integrity_score: number; tab_switch_count: number; blur_count: number; paste_count: number; fullscreen_exit_count: number }>(
      `/api/ai-interview/sessions/${encodeURIComponent(sessionId)}/event`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ event_type: eventType, detail }),
      }
    ),
  finishAiSession: (sessionId: string) =>
    request<{ session: Record<string, unknown>; report: Record<string, unknown> }>(
      `/api/ai-interview/sessions/${encodeURIComponent(sessionId)}/finish`,
      { method: "POST" }
    ),
  staffCohortAnalytics: (cfgId: string, cutoff?: number, minIntegrity = 60) => {
    const qs = new URLSearchParams();
    if (cutoff !== undefined) qs.set("cutoff", String(cutoff));
    qs.set("min_integrity", String(minIntegrity));
    return request<{
      config: { id: string; company_name: string; role_title: string; shortlist_cutoff: number };
      total_completed: number;
      total_sessions: number;
      shortlisted_count: number;
      shortlist_cutoff: number;
      min_integrity: number;
      avg_score: number;
      rankings: {
        rank: number; session_id: string; student_id: string; candidate_ref: string;
        department: string; overall_score: number; percentile: number; final_theta: number;
        integrity_score: number; shortlisted: boolean; completed_at: string | null;
      }[];
      by_department: { department: string; count: number; avg_score: number; max_score: number; shortlisted_count: number }[];
    }>(`/api/staff/ai-interview/configs/${encodeURIComponent(cfgId)}/analytics?${qs.toString()}`);
  },
  staffExportCohortCsv: async (cfgId: string, cutoff?: number) => {
    const supaToken = supabaseTokenGetter ? supabaseTokenGetter() : null;
    const headers: Record<string, string> = {};
    if (supaToken) headers.Authorization = `Bearer ${supaToken}`;
    const qs = cutoff !== undefined ? `?cutoff=${cutoff}` : "";
    const res = await fetch(`/api/staff/ai-interview/configs/${encodeURIComponent(cfgId)}/export.csv${qs}`, { headers });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `ai-interview-rankings-${cfgId.slice(0, 8)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  },
};
