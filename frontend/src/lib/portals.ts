import type React from "react";
import {
  BarChart3,
  BookOpen,
  Bot,
  Briefcase,
  Building2,
  ClipboardCheck,
  Database,
  FileSpreadsheet,
  FileText,
  GitBranch,
  Globe,
  GraduationCap,
  LayoutDashboard,
  MessageSquare,
  Mic,
  ShieldCheck,
  SlidersHorizontal,
  Target,
  Terminal,
  UserCheck,
  Users,
} from "lucide-react";
import type { UserRole } from "../contexts/AuthContext";
import type { PageId } from "../components/Layout";

export type PortalId = "student" | "professor" | "hr" | "officer" | "principal";

export type CareerTabId =
  | "ats"
  | "roadmap"
  | "portfolio"
  | "interview-bank"
  | "ai-interview"
  | "jobs"
  | "assessments"
  | "profile"
  | "hr";

export interface PortalNavItem {
  id: string;
  page: PageId;
  careerTab?: CareerTabId;
  label: string;
  hint: string;
  section: string;
  icon: React.ComponentType<{ className?: string }>;
  adminOnly?: boolean;
}

export interface PortalConfig {
  id: PortalId;
  title: string;
  shortTitle: string;
  tagline: string;
  audience: string;
  badgeClass: string;
  borderHoverClass: string;
  accentDotClass: string;
  icon: React.ComponentType<{ className?: string }>;
  allowedRoles: readonly UserRole[];
  defaultPage: PageId;
  defaultCareerTab?: CareerTabId;
  allowedCareerTabs: readonly CareerTabId[];
  highlights: readonly string[];
  allowPublicPreview?: boolean;
  navItems: readonly PortalNavItem[];
}

export const PORTALS: Record<PortalId, PortalConfig> = {
  student: {
    id: "student",
    title: "Student Portal",
    shortTitle: "Student",
    tagline: "Build a standout resume, close skill gaps, practice AI interviews, and apply to verified recruiters.",
    audience: "Students & Job Seekers",
    badgeClass: "bg-sky-50 text-sky-700 border-sky-200 dark:bg-sky-950/50 dark:text-sky-300 dark:border-sky-800",
    borderHoverClass: "hover:border-sky-400 dark:hover:border-sky-600",
    accentDotClass: "bg-sky-500",
    icon: GraduationCap,
    allowedRoles: ["student", "admin", "principal"],
    defaultPage: "career",
    defaultCareerTab: "ats",
    allowedCareerTabs: ["ats", "roadmap", "portfolio", "interview-bank", "ai-interview", "jobs", "assessments", "profile", "hr"],
    highlights: ["Resume ATS & LinkedIn Audit", "Skill Gap Roadmap", "AI Mock Interviewer (14.009)", "Interview Bank & RAG (14.008)", "400+ Live Jobs"],
    allowPublicPreview: true,
    navItems: [
      { id: "st-ats", page: "career", careerTab: "ats", label: "Resume ATS", hint: "ATS estimate, JD compare, improvement plan & LinkedIn PDF audit", section: "Career Prep", icon: FileText },
      { id: "st-roadmap", page: "career", careerTab: "roadmap", label: "Skill Roadmap", hint: "Market skill gaps, weekly study plan & resource links", section: "Career Prep", icon: Target },
      { id: "st-portfolio", page: "career", careerTab: "portfolio", label: "Portfolio Audit", hint: "GitHub profile, README/CI quality & PageSpeed review", section: "Career Prep", icon: Globe },
      { id: "st-bank", page: "career", careerTab: "interview-bank", label: "Interview Bank", hint: "Anonymized campus interview repository & RAG Q&A (14.008)", section: "Interview Practice", icon: BookOpen },
      { id: "st-ai", page: "career", careerTab: "ai-interview", label: "AI Interviewer", hint: "Adaptive 30-min IRT mock interview with rubric report (14.009)", section: "Interview Practice", icon: Mic },
      { id: "st-jobs", page: "career", careerTab: "jobs", label: "Jobs & Apply", hint: "Campus openings + 400+ real live market jobs", section: "Placements", icon: Briefcase },
      { id: "st-assess", page: "career", careerTab: "assessments", label: "Assessments", hint: "Server-graded recruiter screening tests", section: "Placements", icon: ClipboardCheck },
      { id: "st-hr", page: "career", careerTab: "hr", label: "HR Connect", hint: "Realtime chat, video calls & scheduled interviews", section: "Placements", icon: MessageSquare },
      { id: "st-profile", page: "career", careerTab: "profile", label: "Profile & Accounts", hint: "Resume versions, consent, LinkedIn/LeetCode & data export", section: "Account", icon: UserCheck },
      { id: "st-outcomes", page: "students", label: "Seat Outcomes", hint: "Campus allocation eligibility & branch outcomes", section: "Account", icon: GraduationCap },
    ],
  },
  professor: {
    id: "professor",
    title: "Professor / Trainer Portal",
    shortTitle: "Professor",
    tagline: "Mentor students, verify interview experiences, configure AI mock drills, and manage faculty projects.",
    audience: "Faculty, Trainers & Dept Coordinators",
    badgeClass: "bg-violet-50 text-violet-700 border-violet-200 dark:bg-violet-950/50 dark:text-violet-300 dark:border-violet-800",
    borderHoverClass: "hover:border-violet-400 dark:hover:border-violet-600",
    accentDotClass: "bg-violet-500",
    icon: BookOpen,
    allowedRoles: ["professor", "trainer", "coordinator", "placement_officer", "principal", "admin"],
    defaultPage: "career",
    defaultCareerTab: "interview-bank",
    allowedCareerTabs: ["interview-bank", "ai-interview"],
    highlights: ["Moderate Interview Repo (14.008)", "Configure AI Drills (14.009)", "Department Analytics", "Faculty Projects & Roster"],
    navItems: [
      { id: "pr-bank", page: "career", careerTab: "interview-bank", label: "Repo Moderation", hint: "Verify anonymized student experiences & view company reports (14.008)", section: "Training & Prep", icon: BookOpen },
      { id: "pr-ai", page: "career", careerTab: "ai-interview", label: "AI Drills & Cohort", hint: "Configure adaptive AI interviews & department readiness (14.009)", section: "Training & Prep", icon: Mic },
      { id: "pr-openings", page: "openings", label: "Faculty Openings", hint: "Project & research seats ranked by student eligibility", section: "Department", icon: Briefcase },
      { id: "pr-students", page: "students", label: "Student Roster", hint: "Student eligibility, preferences & seat outcomes", section: "Department", icon: GraduationCap },
      { id: "pr-advisor", page: "ai-hub", label: "AI Advisor", hint: "Pipeline bottleneck intelligence & RAG advisor", section: "Insights", icon: Bot },
      { id: "pr-dash", page: "dashboard", label: "Placement Overview", hint: "Department fill rates & branch allocation snapshot", section: "Insights", icon: LayoutDashboard },
    ],
  },
  hr: {
    id: "hr",
    title: "HR / Recruiter Portal",
    shortTitle: "HR Portal",
    tagline: "Post openings, run fair 5-signal live candidate scans, grade tests, and call or video-interview talent.",
    audience: "Verified Corporate Recruiters",
    badgeClass: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800",
    borderHoverClass: "hover:border-emerald-400 dark:hover:border-emerald-600",
    accentDotClass: "bg-emerald-500",
    icon: Briefcase,
    allowedRoles: ["hr", "admin"],
    defaultPage: "career",
    defaultCareerTab: "jobs",
    allowedCareerTabs: ["jobs", "assessments", "hr"],
    highlights: ["Post Jobs & Shortlist", "5-Signal Candidate Scan", "WebRTC / Phone / Email", "Timed Assessments"],
    navItems: [
      { id: "hr-jobs", page: "career", careerTab: "jobs", label: "Jobs & Applicants", hint: "Post roles, review opt-in applicants & run live candidate scan", section: "Hiring Desk", icon: Briefcase },
      { id: "hr-assess", page: "career", careerTab: "assessments", label: "Assessments", hint: "Build & auto-grade screening assessments", section: "Hiring Desk", icon: ClipboardCheck },
      { id: "hr-chat", page: "career", careerTab: "hr", label: "HR Connect", hint: "Realtime chat, phone/WebRTC/Jitsi calls & .ics scheduling", section: "Hiring Desk", icon: MessageSquare },
      { id: "hr-openings", page: "openings", label: "Campus Openings", hint: "View seat capacity and score-ranked campus applicants", section: "Talent Pool", icon: Building2 },
      { id: "hr-students", page: "students", label: "Student Directory", hint: "Inspect anonymized campus eligibility & outcomes", section: "Talent Pool", icon: GraduationCap },
    ],
  },
  officer: {
    id: "officer",
    title: "Hiring / Placement Officer",
    shortTitle: "Officer",
    tagline: "Run DAA + DBMS allocation algorithms, ingest datasets, enforce overrides, and govern placement drives.",
    audience: "Training & Placement Cell Officers",
    badgeClass: "bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-800",
    borderHoverClass: "hover:border-amber-400 dark:hover:border-amber-600",
    accentDotClass: "bg-amber-500",
    icon: SlidersHorizontal,
    allowedRoles: ["placement_officer", "admin"],
    defaultPage: "dashboard",
    defaultCareerTab: "ai-interview",
    allowedCareerTabs: ["ai-interview", "interview-bank", "jobs", "hr"],
    highlights: ["6 Allocation Algorithms", "ETL Data Studio & SQL", "Manual Override & PIN Lock", "Shortlist & Audit Exports"],
    navItems: [
      { id: "of-dash", page: "dashboard", label: "Dashboard", hint: "Drive overview, fill rates, and branch metrics", section: "Allocation Engine", icon: LayoutDashboard },
      { id: "of-lab", page: "matching-lab", label: "Matching Lab", hint: "Bipartite graph & Ford-Fulkerson augmenting path stepper", section: "Allocation Engine", icon: GitBranch },
      { id: "of-cmp", page: "compare", label: "Compare Algorithms", hint: "Algorithm matrix & scalability benchmark", section: "Allocation Engine", icon: BarChart3 },
      { id: "of-etl", page: "data-studio", label: "Data Studio & ETL", hint: "Ingest CSV/JSON datasets & repair anomalies", section: "Allocation Engine", icon: Database },
      { id: "of-ovr", page: "overrides", label: "Manual Override", hint: "Reassign seats under SQLite capacity triggers", section: "Operations", icon: SlidersHorizontal },
      { id: "of-ai-int", page: "career", careerTab: "ai-interview", label: "AI Interview Console", hint: "Configure campus AI interviews, rankings & shortlists (14.009)", section: "Operations", icon: Mic },
      { id: "of-repo", page: "career", careerTab: "interview-bank", label: "Repo Governance", hint: "Verify student experiences & export company reports (14.008)", section: "Operations", icon: BookOpen },
      { id: "of-open", page: "openings", label: "Opening View", hint: "Company & project openings with ranked applicants", section: "Directory", icon: Briefcase },
      { id: "of-stud", page: "students", label: "Student View", hint: "Eligibility, preferences & seat outcomes", section: "Directory", icon: GraduationCap },
      { id: "of-sql", page: "sql-console", label: "SQL Console", hint: "Read-only SQL console & 10 prepared report queries", section: "Governance", icon: Terminal },
      { id: "of-sec", page: "security", label: "Security & Audit", hint: "Officer PIN lock, readiness audit & backups", section: "Governance", icon: ShieldCheck },
      { id: "of-exp", page: "export", label: "Exports", hint: "Download CSV rosters & printable placement reports", section: "Governance", icon: FileSpreadsheet },
      { id: "of-roles", page: "admin-roles", label: "User Roles", hint: "Verify HR accounts & assign portal roles", section: "Governance", icon: Users, adminOnly: true },
    ],
  },
  principal: {
    id: "principal",
    title: "Principal / Management",
    shortTitle: "Principal",
    tagline: "Executive command view of campus readiness, cohort rankings, audit compliance, and institutional KPIs.",
    audience: "Principal, Dean & Campus Management",
    badgeClass: "bg-indigo-50 text-indigo-700 border-indigo-200 dark:bg-indigo-950/50 dark:text-indigo-300 dark:border-indigo-800",
    borderHoverClass: "hover:border-indigo-400 dark:hover:border-indigo-600",
    accentDotClass: "bg-indigo-500",
    icon: Building2,
    allowedRoles: ["principal", "admin"],
    defaultPage: "dashboard",
    defaultCareerTab: "ai-interview",
    allowedCareerTabs: ["ai-interview", "interview-bank"],
    highlights: ["Executive Placement KPIs", "Cohort Readiness (14.009)", "Institutional Repo Insights", "Audit & Role Governance"],
    navItems: [
      { id: "mg-dash", page: "dashboard", label: "Executive Overview", hint: "Campus-wide fill rates, branch parity & placement KPIs", section: "Executive View", icon: LayoutDashboard },
      { id: "mg-cmp", page: "compare", label: "Algorithm Benchmarks", hint: "Fairness & efficiency comparison across matching engines", section: "Executive View", icon: BarChart3 },
      { id: "mg-ai", page: "ai-hub", label: "AI Intelligence", hint: "Bottleneck diagnostics & strategic placement advisor", section: "Executive View", icon: Bot },
      { id: "mg-cohort", page: "career", careerTab: "ai-interview", label: "Cohort Readiness", hint: "Department AI interview analytics & shortlists (14.009)", section: "Institutional Prep", icon: Mic },
      { id: "mg-repo", page: "career", careerTab: "interview-bank", label: "Repo Insights", hint: "Company & role-wise interview feedback reports (14.008)", section: "Institutional Prep", icon: BookOpen },
      { id: "mg-exp", page: "export", label: "Executive Reports", hint: "Printable briefings & CSV governance exports", section: "Governance", icon: FileSpreadsheet },
      { id: "mg-sec", page: "security", label: "Security & Audit", hint: "Operational audit log, PIN policy & backup status", section: "Governance", icon: ShieldCheck },
      { id: "mg-roles", page: "admin-roles", label: "Role Governance", hint: "Inspect & manage HR, faculty & officer roles (Admin)", section: "Governance", icon: Users, adminOnly: true },
    ],
  },
};

export const PORTAL_ORDER: readonly PortalId[] = [
  "student",
  "professor",
  "hr",
  "officer",
  "principal",
];

export function isPortalId(value: string): value is PortalId {
  return value in PORTALS;
}

export function getDefaultPortalForRole(role: UserRole | null | undefined): PortalId {
  switch (role) {
    case "hr":
      return "hr";
    case "professor":
    case "trainer":
    case "coordinator":
      return "professor";
    case "placement_officer":
      return "officer";
    case "principal":
      return "principal";
    case "admin":
      return "officer";
    default:
      return "student";
  }
}

export function canAccessPortal(
  portalId: PortalId,
  role: UserRole | null | undefined,
  signedIn: boolean
): boolean {
  const cfg = PORTALS[portalId];
  if (!signedIn) {
    return Boolean(cfg.allowPublicPreview);
  }
  if (!role) return false;
  return cfg.allowedRoles.includes(role);
}
