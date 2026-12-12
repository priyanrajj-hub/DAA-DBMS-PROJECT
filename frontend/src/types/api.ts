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
        opening_id: number;
        org_name: string;
        title: string | null;
        pref_rank: number | null;
        is_manual_override: boolean;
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
  }[];
}
