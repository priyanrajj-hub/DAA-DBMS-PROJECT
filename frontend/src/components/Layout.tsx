import React, { useState } from "react";
import {
  BarChart3,
  Bot,
  Briefcase,
  Building2,
  Database,
  FileSpreadsheet,
  GitBranch,
  GraduationCap,
  LayoutDashboard,
  LayoutGrid,
  Lock,
  Menu,
  Moon,
  ShieldCheck,
  SlidersHorizontal,
  Sun,
  Terminal,
  Unlock,
  UserCheck,
  Users,
  X,
} from "lucide-react";
import { NotificationBell } from "./NotificationBell";
import { CategorySwitch } from "./UiPrimitives";
import type { CategoryKind, InstitutionConfig, SecurityStatus } from "../types/api";
import type { UserRole } from "../contexts/AuthContext";
import type { CareerTabId, PortalConfig, PortalNavItem } from "../lib/portals";

export type PageId =
  | "portals"
  | "dashboard"
  | "career"
  | "matching-lab"
  | "compare"
  | "data-studio"
  | "ai-hub"
  | "students"
  | "openings"
  | "sql-console"
  | "overrides"
  | "security"
  | "admin-roles"
  | "export";

interface NavItem {
  id: PageId;
  label: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
  section: "Workspace" | "Directory" | "Administration";
}

export const NAV_ITEMS: NavItem[] = [
  { id: "portals", label: "All Portals", hint: "Switch between Student, Professor, HR, Officer & Principal portals", icon: LayoutGrid, section: "Workspace" },
  { id: "dashboard", label: "Dashboard", hint: "Placement overview, fill rates, and branch metrics", icon: LayoutDashboard, section: "Workspace" },
  { id: "matching-lab", label: "Matching Lab", hint: "Bipartite graph and Ford-Fulkerson augmenting path stepper", icon: GitBranch, section: "Workspace" },
  { id: "compare", label: "Compare", hint: "Algorithm comparison matrix and scalability benchmark", icon: BarChart3, section: "Workspace" },
  { id: "data-studio", label: "Data Studio", hint: "Ingest raw CSV/JSON or online datasets and inspect repairs", icon: Database, section: "Workspace" },
  { id: "career", label: "Career Hub", hint: "Resume ATS, skill gaps and HR chat", icon: GraduationCap, section: "Workspace" },
  { id: "ai-hub", label: "AI & Intelligence", hint: "Pipeline bottleneck intelligence, RAG vector DB, and placement advisor", icon: Bot, section: "Workspace" },
  { id: "students", label: "Student View", hint: "Student eligibility, preferences, and seat outcomes", icon: GraduationCap, section: "Directory" },
  { id: "openings", label: "Opening View", hint: "Company and project openings with score-ranked applicants", icon: Briefcase, section: "Directory" },
  { id: "sql-console", label: "SQL Console", hint: "Read-only SQL console and 10 prepared report queries", icon: Terminal, section: "Administration" },
  { id: "overrides", label: "Manual Override", hint: "Reassign seats under SQLite capacity triggers", icon: SlidersHorizontal, section: "Administration" },
  { id: "security", label: "Security & Audit", hint: "Officer PIN lock, readiness audit, operational log & backups", icon: ShieldCheck, section: "Administration" },
  { id: "admin-roles", label: "User Roles", hint: "Approve HR verification requests and manage admin roles", icon: Users, section: "Administration" },
  { id: "export", label: "Export", hint: "Download CSV rosters and printable executive report", icon: FileSpreadsheet, section: "Administration" },
];

export function Layout({
  activePage,
  onNavigate,
  activePortal,
  activeCareerTab,
  onSelectPortalItem,
  onOpenPortalHub,
  category,
  onCategoryChange,
  darkMode,
  onToggleTheme,
  institution,
  onOpenCollegeModal,
  securityStatus,
  userRole,
  onOpenAuth,
  children,
}: {
  activePage: PageId;
  onNavigate: (page: PageId) => void;
  activePortal?: PortalConfig | null;
  activeCareerTab?: CareerTabId;
  onSelectPortalItem?: (item: PortalNavItem) => void;
  onOpenPortalHub?: () => void;
  category: CategoryKind;
  onCategoryChange: (k: CategoryKind) => void;
  darkMode: boolean;
  onToggleTheme: () => void;
  institution?: InstitutionConfig | null;
  onOpenCollegeModal?: () => void;
  securityStatus?: SecurityStatus | null;
  userRole?: UserRole | null;
  onOpenAuth?: () => void;
  children: React.ReactNode;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const sections: ("Workspace" | "Directory" | "Administration")[] = ["Workspace", "Directory", "Administration"];
  const portalSections = activePortal
    ? Array.from(new Set(activePortal.navItems.filter((it) => !it.adminOnly || userRole === "admin").map((it) => it.section)))
    : [];

  React.useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMobileOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mobileOpen]);

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between">
      <div>
        <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-4 dark:border-zinc-800">
          <div className="flex items-center gap-2.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-zinc-900 text-xs font-bold text-white dark:bg-zinc-100 dark:text-zinc-900">
              A
            </div>
            <div>
              <div className="text-sm font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
                AllocIQ
              </div>
              <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                Campus Placement Suite
              </div>
            </div>
          </div>
          <button
            type="button"
            className="rounded-md p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800 lg:hidden"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation menu"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {activePortal && (
          <div className="border-b border-zinc-200 px-3 py-2.5 dark:border-zinc-800">
            <div className={`rounded-lg border px-2.5 py-2 ${activePortal.badgeClass}`}>
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className={`h-2 w-2 shrink-0 rounded-full ${activePortal.accentDotClass}`} />
                  <span className="truncate text-[11px] font-semibold">
                    {activePortal.shortTitle} Portal
                  </span>
                </div>
                {onOpenPortalHub && (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenPortalHub();
                      setMobileOpen(false);
                    }}
                    className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-medium underline underline-offset-2 opacity-90 hover:opacity-100"
                  >
                    Switch
                  </button>
                )}
              </div>
            </div>
          </div>
        )}

        <nav aria-label="Primary navigation" className="space-y-5 px-3 py-4">
          {activePortal && onSelectPortalItem
            ? portalSections.map((sec) => (
                <div key={sec}>
                  <div className="mb-1.5 px-2.5 text-[11px] font-medium text-zinc-400 dark:text-zinc-500">
                    {sec}
                  </div>
                  <ul className="space-y-0.5">
                    {activePortal.navItems
                      .filter((item) => item.section === sec && (!item.adminOnly || userRole === "admin"))
                      .map((item) => {
                        const Icon = item.icon;
                        const active =
                          activePage === item.page &&
                          (item.page !== "career" || !item.careerTab || activeCareerTab === item.careerTab);
                        return (
                          <li key={item.id}>
                            <button
                              type="button"
                              onClick={() => {
                                onSelectPortalItem(item);
                                setMobileOpen(false);
                              }}
                              aria-current={active ? "page" : undefined}
                              className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-500 ${
                                active
                                  ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                                  : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-zinc-800/70 dark:hover:text-zinc-100"
                              }`}
                            >
                              <Icon
                                className={`h-4 w-4 shrink-0 ${
                                  active
                                    ? "text-white dark:text-zinc-900"
                                    : "text-zinc-400 dark:text-zinc-500"
                                }`}
                              />
                              <span className="truncate">{item.label}</span>
                            </button>
                          </li>
                        );
                      })}
                  </ul>
                </div>
              ))
            : sections.map((sec) => (
                <div key={sec}>
                  <div className="mb-1.5 px-2.5 text-[11px] font-medium text-zinc-400 dark:text-zinc-500">
                    {sec}
                  </div>
                  <ul className="space-y-0.5">
                    {NAV_ITEMS.filter(
                      (item) =>
                        item.section === sec &&
                        (item.id !== "admin-roles" || userRole === "admin")
                    ).map((item) => {
                      const Icon = item.icon;
                      const active = activePage === item.id;
                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            onClick={() => {
                              onNavigate(item.id);
                              setMobileOpen(false);
                            }}
                            aria-current={active ? "page" : undefined}
                            className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left text-[13px] font-medium transition focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-500 ${
                              active
                                ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                                : "text-zinc-600 hover:bg-zinc-100 hover:text-zinc-950 dark:text-zinc-400 dark:hover:bg-zinc-800/70 dark:hover:text-zinc-100"
                            }`}
                          >
                            <Icon
                              className={`h-4 w-4 shrink-0 ${
                                active
                                  ? "text-white dark:text-zinc-900"
                                  : "text-zinc-400 dark:text-zinc-500"
                              }`}
                            />
                            <span className="truncate">{item.label}</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ))}
        </nav>
      </div>

      <div className="border-t border-zinc-200 p-3 dark:border-zinc-800">
        <button
          type="button"
          onClick={onOpenCollegeModal}
          className="w-full rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2.5 text-left text-[11px] text-zinc-500 transition hover:border-zinc-400 hover:bg-zinc-100/80 dark:border-zinc-800 dark:bg-zinc-900/70 dark:text-zinc-400 dark:hover:border-zinc-600"
        >
          <div className="flex items-center justify-between gap-1">
            <span className="truncate font-semibold text-zinc-800 dark:text-zinc-100">
              {institution?.academic_cycle || "2026–27 Placement Cycle"}
            </span>
            <Building2 className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
          </div>
          <div className="mt-0.5 truncate text-[10px]">
            {institution?.college_short || "AllocIQ Campus"} · Configure College
          </div>
        </button>
      </div>
    </div>
  );

  const activePortalNav = activePortal?.navItems.find(
    (n) => n.page === activePage && (n.page !== "career" || !n.careerTab || n.careerTab === activeCareerTab)
  );
  const currentNav = activePortalNav
    ? { label: activePortalNav.label, hint: activePortalNav.hint }
    : (NAV_ITEMS.find((n) => n.id === activePage) ?? NAV_ITEMS[0]);

  return (
    <div className="flex min-h-screen bg-[#fafafa] text-zinc-950 dark:bg-[#09090b] dark:text-zinc-100">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-lg focus:bg-zinc-900 focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-white dark:focus:bg-zinc-100 dark:focus:text-zinc-900"
      >
        Skip to main content
      </a>
      <aside className="hidden w-56 shrink-0 border-r border-zinc-200 bg-white dark:border-zinc-800 dark:bg-[#0c0c0e] lg:block no-print">
        <div className="sticky top-0 h-screen overflow-y-auto">{sidebarContent}</div>
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden no-print">
          <div
            className="fixed inset-0 bg-black/40 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 w-60 bg-white dark:bg-[#0c0c0e] shadow-xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 border-b border-zinc-200 bg-white/90 px-4 py-3 backdrop-blur-md dark:border-zinc-800 dark:bg-[#09090b]/90 sm:px-6 no-print">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-lg border border-zinc-200 p-1.5 text-zinc-600 hover:bg-zinc-100 dark:border-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-800 lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div>
              <h1 className="text-base font-semibold tracking-tight text-zinc-950 dark:text-zinc-50">
                {currentNav.label}
              </h1>
              <p className="hidden text-xs text-zinc-500 dark:text-zinc-400 sm:block">
                {currentNav.hint}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <NotificationBell />
            {onOpenPortalHub && activePage !== "portals" && (
              <button
                type="button"
                onClick={onOpenPortalHub}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                <LayoutGrid className="h-3.5 w-3.5 text-zinc-500 dark:text-zinc-400" />
                <span className="hidden sm:inline">Portals</span>
              </button>
            )}
            {onOpenAuth && (
              <button
                type="button"
                onClick={onOpenAuth}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                <UserCheck className="h-3.5 w-3.5 text-zinc-500 dark:text-zinc-400" />
                <span className="hidden sm:inline">
                  {userRole ? userRole.toUpperCase() : "Sign in"}
                </span>
              </button>
            )}
            {securityStatus?.lock_enabled && (
              <button
                type="button"
                onClick={() => onNavigate("security")}
                className={`inline-flex items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition ${
                  securityStatus.is_unlocked
                    ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/40 dark:text-emerald-300"
                    : "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"
                }`}
              >
                {securityStatus.is_unlocked ? (
                  <Unlock className="h-3.5 w-3.5" />
                ) : (
                  <Lock className="h-3.5 w-3.5" />
                )}
                <span className="hidden sm:inline">
                  {securityStatus.is_unlocked ? "Officer" : "Read-Only"}
                </span>
              </button>
            )}
            {onOpenCollegeModal && (
              <button
                type="button"
                onClick={onOpenCollegeModal}
                aria-label="Configure college workspace"
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                <Building2 className="h-3.5 w-3.5 text-zinc-500 dark:text-zinc-400" />
                <span className="hidden md:inline max-w-[140px] truncate">
                  {institution?.college_short || "College Setup"}
                </span>
              </button>
            )}
            {activePage !== "ai-hub" && (
              <button
                type="button"
                onClick={() => onNavigate("ai-hub")}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
              >
                <Bot className="h-3.5 w-3.5 text-zinc-600 dark:text-zinc-300" />
                <span className="hidden sm:inline">Ask AI</span>
              </button>
            )}
            <CategorySwitch value={category} onChange={onCategoryChange} />
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition hover:bg-zinc-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-500 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              {darkMode ? (
                <>
                  <Sun className="h-3.5 w-3.5 text-amber-500" />
                  <span className="hidden sm:inline">Light</span>
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5 text-zinc-600" />
                  <span className="hidden sm:inline">Dark</span>
                </>
              )}
            </button>
          </div>
        </header>

        <main id="main-content" tabIndex={-1} className="mx-auto w-full max-w-[1440px] flex-1 p-4 sm:p-6 focus:outline-none">{children}</main>
      </div>
    </div>
  );
}
