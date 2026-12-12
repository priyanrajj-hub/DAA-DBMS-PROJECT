import React, { useState } from "react";
import {
  ArrowLeftRight,
  BarChart3,
  Briefcase,
  Database,
  FileSpreadsheet,
  GitBranch,
  GraduationCap,
  LayoutDashboard,
  Menu,
  Moon,
  SlidersHorizontal,
  Sun,
  Terminal,
  X,
} from "lucide-react";
import { CategorySwitch } from "./UiPrimitives";
import type { CategoryKind } from "../types/api";

export type PageId =
  | "dashboard"
  | "matching-lab"
  | "compare"
  | "data-studio"
  | "students"
  | "openings"
  | "sql-console"
  | "overrides"
  | "export";

interface NavItem {
  id: PageId;
  label: string;
  hint: string;
  icon: React.ComponentType<{ className?: string }>;
  section: "Core" | "Entities" | "DBMS & Admin";
}

export const NAV_ITEMS: NavItem[] = [
  { id: "dashboard", label: "Dashboard", hint: "KPIs & branch analytics", icon: LayoutDashboard, section: "Core" },
  { id: "matching-lab", label: "Matching Lab", hint: "Bipartite graph & stepper", icon: GitBranch, section: "Core" },
  { id: "compare", label: "Compare", hint: "6 algos & scalability", icon: BarChart3, section: "Core" },
  { id: "data-studio", label: "Data Studio", hint: "ETL cleaning & quality log", icon: Database, section: "Core" },
  { id: "students", label: "Student View", hint: "Eligibility & seats", icon: GraduationCap, section: "Entities" },
  { id: "openings", label: "Opening View", hint: "Applicants by score", icon: Briefcase, section: "Entities" },
  { id: "sql-console", label: "SQL Console", hint: "10 nested report queries", icon: Terminal, section: "DBMS & Admin" },
  { id: "overrides", label: "Manual Override", hint: "Trigger-guarded moves", icon: SlidersHorizontal, section: "DBMS & Admin" },
  { id: "export", label: "Export", hint: "CSV & printable report", icon: FileSpreadsheet, section: "DBMS & Admin" },
];

export function Layout({
  activePage,
  onNavigate,
  category,
  onCategoryChange,
  darkMode,
  onToggleTheme,
  children,
}: {
  activePage: PageId;
  onNavigate: (page: PageId) => void;
  category: CategoryKind;
  onCategoryChange: (k: CategoryKind) => void;
  darkMode: boolean;
  onToggleTheme: () => void;
  children: React.ReactNode;
}) {
  const [mobileOpen, setMobileOpen] = useState(false);

  const sections: ("Core" | "Entities" | "DBMS & Admin")[] = ["Core", "Entities", "DBMS & Admin"];

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between">
      <div>
        <div className="flex items-center justify-between px-4 py-5 border-b border-slate-200 dark:border-slate-800/80">
          <div className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-500 to-cyan-500 text-white shadow-md shadow-indigo-500/25">
              <ArrowLeftRight className="h-5 w-5" />
            </div>
            <div>
              <div className="text-base font-bold tracking-tight text-slate-900 dark:text-white">
                Alloc<span className="text-indigo-500">IQ</span>
              </div>
              <div className="text-[10px] font-medium uppercase tracking-widest text-slate-500 dark:text-slate-400">
                Bipartite Engine
              </div>
            </div>
          </div>
          <button
            type="button"
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 lg:hidden"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation menu"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <nav aria-label="Primary navigation" className="space-y-5 px-3 py-4">
          {sections.map((sec) => (
            <div key={sec}>
              <div className="mb-1.5 px-2.5 text-[10px] font-semibold uppercase tracking-widest text-slate-400 dark:text-slate-500">
                {sec}
              </div>
              <ul className="space-y-1">
                {NAV_ITEMS.filter((item) => item.section === sec).map((item) => {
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
                        className={`group flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
                          active
                            ? "bg-indigo-600 text-white shadow-sm shadow-indigo-600/25"
                            : "text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-800/70 dark:hover:text-white"
                        }`}
                      >
                        <Icon
                          className={`h-4 w-4 shrink-0 ${
                            active
                              ? "text-white"
                              : "text-slate-400 group-hover:text-indigo-500 dark:text-slate-400"
                          }`}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-medium">{item.label}</div>
                          <div
                            className={`truncate text-[10px] ${
                              active ? "text-indigo-100" : "text-slate-400 dark:text-slate-500"
                            }`}
                          >
                            {item.hint}
                          </div>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </nav>
      </div>

      <div className="border-t border-slate-200 p-3 dark:border-slate-800/80">
        <div className="rounded-xl bg-slate-100/90 p-3 text-xs dark:bg-slate-900/90">
          <div className="font-semibold text-slate-700 dark:text-slate-200">DBMS + DAA Architecture</div>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
            3NF SQLite + Capacity Triggers · Pure Python Residual Network
          </p>
        </div>
      </div>
    </div>
  );

  const currentNav = NAV_ITEMS.find((n) => n.id === activePage)!;

  return (
    <div className="flex min-h-screen bg-slate-50 text-slate-900 dark:bg-[#090d16] dark:text-slate-100">
      {/* Desktop sidebar */}
      <aside className="hidden w-64 shrink-0 border-r border-slate-200 bg-white dark:border-slate-800/80 dark:bg-[#0c121e] lg:block no-print">
        <div className="sticky top-0 h-screen overflow-y-auto">{sidebarContent}</div>
      </aside>

      {/* Mobile drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden no-print">
          <div
            className="fixed inset-0 bg-black/50 backdrop-blur-xs"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 w-64 bg-white dark:bg-[#0c121e] shadow-2xl">
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Main content */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 bg-white/85 px-4 py-3 backdrop-blur-md dark:border-slate-800/80 dark:bg-[#090d16]/85 sm:px-6 no-print">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-slate-800 lg:hidden"
            >
              <Menu className="h-4 w-4" />
            </button>
            <div>
              <h1 className="text-base font-bold tracking-tight text-slate-900 dark:text-white sm:text-lg">
                {currentNav.label}
              </h1>
              <p className="hidden text-xs text-slate-500 dark:text-slate-400 sm:block">
                {currentNav.hint}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <CategorySwitch value={category} onChange={onCategoryChange} />
            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 shadow-xs transition hover:bg-slate-100 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {darkMode ? (
                <>
                  <Sun className="h-3.5 w-3.5 text-amber-400" />
                  <span className="hidden sm:inline">Light</span>
                </>
              ) : (
                <>
                  <Moon className="h-3.5 w-3.5 text-indigo-500" />
                  <span className="hidden sm:inline">Dark</span>
                </>
              )}
            </button>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6">{children}</main>
      </div>
    </div>
  );
}
