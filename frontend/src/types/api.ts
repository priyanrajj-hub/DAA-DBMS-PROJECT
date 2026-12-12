export type CategoryKind = "PLACEMENT" | "INTERNSHIP" | "PROJECT";

export type AlgorithmName =
  | "Greedy"
  | "FordFulkerson"
  | "EdmondsKarp"
  | "Dinic"
  | "MinCostMaxFlow"
  | "GaleShapley";

export const CATEGORIES: CategoryKind[] = ["PLACEMENT", "INTERNSHIP", "PROJECT"];

export const ALGORITHMS: {
  id: AlgorithmName;
  label: string;
  short: string;
  complexity: string;
  tagline: string;
}[] = [
  {
    id: "MinCostMaxFlow",
    label: "Min-Cost Max-Flow",
    short: "MCMF",
    complexity: "O(F · V · E)",
    tagline: "Maximum seats + best preferences",
  },
  {
    id: "Dinic",
    label: "Dinic's Algorithm",
    short: "Dinic",
    complexity: "O(E · √V)",
    tagline: "Level graph + blocking flow",
  },
  {
    id: "EdmondsKarp",
    label: "Edmonds-Karp",
    short: "EK",
    complexity: "O(V · E²)",
    tagline: "Shortest augmenting path (BFS)",
  },
  {
    id: "FordFulkerson",
    label: "Ford-Fulkerson",
    short: "FF",
    complexity: "O(E · F)",
    tagline: "DFS augmenting paths (step-through)",
  },
  {
    id: "GaleShapley",
    label: "Gale-Shapley",
    short: "GS",
    complexity: "O(E)",
    tagline: "Stable matching (0 blocking pairs)",
  },
  {
    id: "Greedy",
    label: "Greedy Baseline",
    short: "Greedy",
    complexity: "O(S log S + E)",
    tagline: "Highest CGPA picks first",
  },
];

export interface DashboardResponse {
  kind: CategoryKind;
  algorithm: AlgorithmName;
  run_id: number | null;
  kpis: {
    total_students: number;
    total_openings: number;
    total_seats: number;
    kind_openings: number;
    kind_seats: number;
    placed_count: number;
    placement_rate_pct: number;
    seat_utilization_pct: number;
    avg_rank: number | null;
    top_choice: number;
    blocking_pairs: number;
    quality_repairs: number;
  };
  category_summary: {
    kind: CategoryKind;
    openings: number;
    seats: number;
    placed: number;
    rate_pct: number;
    avg_rank: number | null;
    top_choice: number;
    blocking_pairs: number;
  }[];
  opening_fill_rates: {
    opening_id: number;
    org_name: string;
    kind: CategoryKind;
    title: string | null;
    domain?: string | null;
    logo_url?: string | null;
    brand_color?: string | null;
    package_display?: string | null;
    location?: string | null;
    capacity: number;
    min_cgpa: number;
    max_backlogs: number;
    filled: number;
    fill_pct: number;
  }[];
  branch_placement: {
    branch: string;
    students: number;
    placed: number;
    unplaced: number;
    placed_pct: number;
  }[];
  unplaced_students: {
    student_id: number;
    roll_no: string;
    name: string;
    branch: string;
    cgpa: number;
    backlogs: number;
    cgpa_imputed: number;
    eligible_edges: number;
  }[];
}

export interface GraphStudent {
  student_id: number;
  roll_no: string;
  name: string;
  branch: string;
  cgpa: number;
  backlogs: number;
  eligible_edges: number;
  matched_opening_id: number | null;
  is_manual_override: boolean;
}

export interface GraphOpening {
  opening_id: number;
  org_name: string;
  kind: CategoryKind;
  title: string | null;
  domain?: string | null;
  logo_url?: string | null;
  brand_color?: string | null;
  package_display?: string | null;
  location?: string | null;
  capacity: number;
  filled: number;
  min_cgpa: number;
  max_backlogs: number;
  applicants: number;
}

export interface GraphEdge {
  student_id: number;
  opening_id: number;
  pref_rank: number | null;
  score: number;
  skills_matched: number;
  skills_required: number;
  is_matched: boolean;
  is_manual_override?: boolean;
}

export interface AlgoRunMetric {
  run_id: number;
  algorithm: AlgorithmName;
  kind: CategoryKind;
  matched: number;
  avg_rank: number | null;
  top_choice: number;
  blocking_pairs: number;
  runtime_ms: number;
  augmentations: number | null;
}

export interface MatchingGraphResponse {
  kind: CategoryKind;
  algorithm: AlgorithmName;
  run: AlgoRunMetric | null;
  students: GraphStudent[];
  openings: GraphOpening[];
  edges: GraphEdge[];
}

export interface TracePathEdge {
  from_kind: "source" | "student" | "opening" | "sink";
  from_id: number;
  to_kind: "source" | "student" | "opening" | "sink";
  to_id: number;
  is_backward: boolean;
  residual_before: number;
  residual_after: number;
  reverse_residual_before: number;
  reverse_residual_after: number;
}

export interface TraceStep {
  step: number;
  flow: number;
  bottleneck: number;
  path_nodes: { kind: string; id: number }[];
  path_edges: TracePathEdge[];
  rerouted_students: {
    student_id: number;
    from_opening_id: number;
    to_opening_id: number;
    roll_no?: string;
    student_name?: string;
    from_org?: string;
    to_org?: string;
  }[];
  newly_placed_students: number[];
  assign: Record<string, number>;
  opening_loads: Record<string, number>;
  description: string;
}

export interface FordFulkersonTraceResponse {
  kind: CategoryKind;
  max_flow: number;
  total_steps: number;
  reroute_steps: number;
  steps: TraceStep[];
  student_labels: Record<string, { roll_no: string; name: string; cgpa: number; branch: string }>;
  opening_labels: Record<string, { org_name: string; capacity: number }>;
}

export interface CompareResponse {
  kind: CategoryKind;
  algorithms: AlgoRunMetric[];
  insight: string;
  all_categories: AlgoRunMetric[];
  all_insights: Record<CategoryKind, string>;
}

export interface BenchmarkRow {
  students: number;
  openings: number;
  edges: number;
  Greedy: number;
  FordFulkerson: number;
  EdmondsKarp: number;
  Dinic: number;
  MinCostMaxFlow: number;
  GaleShapley: number;
}

export interface DataPreviewResponse {
  stats: {
    raw_students: number;
    unique_students: number;
    duplicates_removed: number;
    raw_openings: number;
    cleaned_openings: number;
    total_seats: number;
    repairs_count: number;
  };
  issue_counts: Record<string, number>;
  students_preview: {
    row_index: number;
    status: "kept" | "duplicate_dropped" | "rejected_invalid";
    raw: Record<string, string>;
    cleaned: {
      student_id: number;
      roll_no: string;
      name: string;
      branch: string;
      cgpa: number;
      cgpa_imputed: number;
      backlogs: number;
      skills: string[];
      pref_names: Record<CategoryKind, string[]>;
    } | null;
    repairs: { issue: string; raw: string; cleaned: string }[];
  }[];
  openings_preview: {
    index: number;
    raw: Record<string, unknown>;
    cleaned: {
      opening_id: number;
      org_name: string;
      kind: CategoryKind;
      title: string | null;
      capacity: number;
      min_cgpa: number;
      max_backlogs: number;
      branches: string[];
      skills: string[];
    };
    repairs: { issue: string; raw: string; cleaned: string }[];
  }[];
}

export interface DataStudioOverviewResponse {
  preview: DataPreviewResponse;
  db_quality_summary: Record<string, number>;
  db_quality_total: number;
  db_quality_logs: {
    log_id: number;
    source: string;
    issue: string;
    detail: string;
    raw_value: string;
    cleaned_value: string;
  }[];
}

export interface StudentSummary {
  student_id: number;
  roll_no: string;
  name: string;
  branch: string;
  cgpa: number;
  cgpa_imputed: number;
  backlogs: number;
  skill_count: number;
  placement_org: string | null;
  internship_org: string | null;
  project_org: string | null;
}

export type OfferStatus = "PENDING" | "ACCEPTED" | "DECLINED" | "HOLD";

export interface InstitutionConfig {
  institution_id: number;
  college_name: string;
  college_short: string;
  coordinator_name: string;
  coordinator_email: string;
  academic_cycle: string;
  gpa_scale: number;
  one_offer_policy: "PER_CATEGORY" | "SINGLE_BEST_OFFER";
  updated_at?: string;
}

export interface CollegePreset {
  id: "engineering_campus" | "autonomous_tech" | "global_coop";
  college_name: string;
  college_short: string;
  coordinator_name: string;
  coordinator_email: string;
  academic_cycle: string;
  description: string;
  seed: number;
  n_students: number;
}

export interface InstitutionResponse {
  institution: InstitutionConfig;
  stats: {
    students: number;
    openings: number;
    seats: number;
    branches: string[];
    offer_counts: Record<string, number>;
  };
  presets: CollegePreset[];
}

export interface CreateOpeningPayload {
  org_name: string;
  kind: CategoryKind;
  title?: string | null;
  capacity: number;
  min_cgpa: number;
  max_backlogs: number;
  branches: string[];
  skills: string[];
  package_display?: string | null;
  location?: string | null;
  rerun_matching?: boolean;
}

export interface StudentDetailResponse {
  student: {
    student_id: number;
    roll_no: string;
    name: string;
    branch: string;
    cgpa: number;
    cgpa_imputed: number;
    backlogs: number;
    resume_text: string;
    skills: string[];
  };
  preferences_by_kind: Record<CategoryKind, OpeningEligibilityItem[]>;
  openings_eligibility: OpeningEligibilityItem[];
  allocations_by_algorithm: Record<
    AlgorithmName,
    Record<
      CategoryKind,
      {
        run_id?: number;
        opening_id: number;
        org_name: string;
        title: string | null;
        logo_url?: string | null;
        brand_color?: string | null;
        package_display?: string | null;
        pref_rank: number | null;
        is_manual_override: boolean;
        offer_status?: OfferStatus;
      } | null
    >
  >;
}

export interface OpeningEligibilityItem {
  opening_id: number;
  org_name: string;
  kind: CategoryKind;
  title: string | null;
  capacity: number;
  min_cgpa: number;
  max_backlogs: number;
  allowed_branches: string[];
  required_skills: string[];
  matched_skills: string[];
  eligible: boolean;
  preferred: boolean;
  pref_rank: number | null;
  in_bipartite_graph: boolean;
  score: number;
  ineligibility_reasons: string[];
}

export interface OpeningSummary {
  opening_id: number;
  org_name: string;
  kind: CategoryKind;
  title: string | null;
  domain?: string | null;
  logo_url?: string | null;
  brand_color?: string | null;
  package_display?: string | null;
  location?: string | null;
  capacity: number;
  min_cgpa: number;
  max_backlogs: number;
  eligible_applicants: number;
  filled: number;
}

export interface OpeningDetailResponse {
  opening: {
    opening_id: number;
    org_name: string;
    kind: CategoryKind;
    title: string | null;
    domain?: string | null;
    logo_url?: string | null;
    brand_color?: string | null;
    package_display?: string | null;
    location?: string | null;
    capacity: number;
    min_cgpa: number;
    max_backlogs: number;
    branches: string[];
    skills: string[];
    filled: number;
    run_id?: number | null;
  };
  algorithm: AlgorithmName;
  applicants: {
    student_id: number;
    roll_no: string;
    name: string;
    branch: string;
    cgpa: number;
    backlogs: number;
    pref_rank: number | null;
    skills_matched: number;
    skills_required: number;
    score: number;
    seated: boolean;
    is_manual_override: boolean;
    offer_status?: OfferStatus | null;
  }[];
}

export type RagNamespace = "student" | "opening" | "etl_audit" | "algorithm_run" | "knowledge";
export type AiProviderChoice = "auto" | "gemini" | "openai";

export interface RagStatus {
  total_chunks: number;
  namespaces: Record<string, number>;
  embedding_model: string;
  embedding_dim: number;
  updated_at: string | null;
  is_stale: boolean;
  duration_ms?: number;
  notes?: string[];
  providers: {
    gemini_configured: boolean;
    openai_configured: boolean;
  };
}

export interface RagHit {
  chunk_id: number;
  namespace: RagNamespace;
  ref_id: string;
  title: string;
  content: string;
  metadata: Record<string, unknown>;
  score: number;
  cosine_score: number;
  lexical_score: number;
}

export interface RagSearchResponse {
  query: string;
  index_model: string;
  query_model: string;
  total_searched: number;
  retrieval_ms: number;
  hits: RagHit[];
}

export interface WhatIfSimulation {
  id: string;
  label: string;
  description: string;
  baseline_matched: number;
  simulated_matched: number;
  delta_seats: number;
  baseline_avg_rank: number | null;
  simulated_avg_rank: number | null;
  simulated_edges: number;
}

export interface UnderfilledOpeningDiagnostic {
  opening_id: number;
  org_name: string;
  title: string | null;
  logo_url?: string | null;
  brand_color?: string | null;
  capacity: number;
  filled: number;
  vacant: number;
  min_cgpa: number;
  max_backlogs: number;
  preferred_applicants: number;
  eligible_applicants: number;
  blocked_by_cgpa: number;
  blocked_by_skill: number;
  blocked_by_branch: number;
  blocked_by_backlogs: number;
  dominant_bottleneck: string;
}

export interface UnplacedProfileDiagnostic {
  student_id: number;
  roll_no: string;
  name: string;
  branch: string;
  cgpa: number;
  backlogs: number;
  eligible_edges: number;
  preferred_count: number;
  primary_blocker: string;
  skills: string[];
}

export interface PipelineIntelligence {
  kind: CategoryKind;
  overview: {
    total_students: number;
    kind_openings: number;
    kind_seats: number;
    placed_mcmf: number;
    unplaced_mcmf: number;
    vacant_seats: number;
    total_preferences: number;
    eligible_edges: number;
    preference_survival_pct: number;
    graph_density_pct: number;
    reroute_gain_vs_greedy: number;
    stability_tax_vs_gs: number;
    mcmf_blocking_pairs: number;
    greedy_matched: number;
    gale_shapley_matched: number;
    etl_repairs_total: number;
    cgpa_imputed_students: number;
    unresolved_preferences: number;
  };
  root_cause_breakdown: { cause: string; count: number }[];
  top_unplaced_high_cgpa: UnplacedProfileDiagnostic[];
  underfilled_openings: UnderfilledOpeningDiagnostic[];
  what_if_simulations: WhatIfSimulation[];
}

export interface PipelineIntelligenceResponse {
  intelligence: PipelineIntelligence;
  rag_status: RagStatus;
}

export interface AiBriefingResponse {
  kind: CategoryKind;
  provider_used: string;
  model_used: string;
  fallback_note: string | null;
  briefing: string;
  diagnostics: PipelineIntelligence;
}

export interface SqlTraceItem {
  sql?: string;
  columns?: string[];
  row_count?: number;
  truncated?: boolean;
  runtime_ms?: number;
  rows?: Record<string, unknown>[];
  error?: string;
}

export interface AiChatResponse {
  reply: string;
  provider_used: string;
  model_used: string;
  fallback_reason: string | null;
  latency_ms: number;
  rag: RagSearchResponse;
  sql_traces: SqlTraceItem[];
}

export interface SecurityStatus {
  lock_enabled: boolean;
  is_unlocked: boolean;
  audit_count: number;
}

export interface AuditLogItem {
  audit_id: number;
  actor: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  detail_json: string;
  created_at: string;
}

export interface AuditLogResponse {
  total: number;
  summary: Record<string, number>;
  logs: AuditLogItem[];
}

export interface ReadinessCheckItem {
  id: string;
  label: string;
  status: "pass" | "warn" | "info";
  detail: string;
}

export interface ReadinessResponse {
  lock_enabled: boolean;
  is_unlocked: boolean;
  triggers: string[];
  metrics: {
    imputed_cgpa_students: number;
    zero_skill_students: number;
    declined_offers: number;
    underfilled_openings: number;
  };
  checks: ReadinessCheckItem[];
}

export interface WaitlistPromoteResponse {
  status: string;
  run_id: number;
  freed_declined: number;
  promoted_count: number;
  freed: { student_id: number; roll_no: string; name: string; org_name: string }[];
  promotions: {
    student_id: number;
    roll_no: string;
    name: string;
    opening_id: number;
    org_name: string;
    score: number;
    pref_rank: number;
  }[];
}
