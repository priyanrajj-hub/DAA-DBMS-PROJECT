import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import { ArrowLeft, ShieldAlert } from "lucide-react";
import { api } from "./api/client";
import { CollegeModal } from "./components/CollegeModal";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { Layout, type PageId } from "./components/Layout";
import { ToastProvider } from "./components/Toast";
import { Card, LoadingState } from "./components/UiPrimitives";
import { AuthProvider, useAuth } from "./contexts/AuthContext";
import {
  PORTALS,
  canAccessPortal,
  getDefaultPortalForRole,
  isPortalId,
  type CareerTabId,
  type PortalId,
  type PortalNavItem,
} from "./lib/portals";
import { AuthPanel } from "./pages/AuthPanel";
import type { AlgorithmName, CategoryKind, InstitutionResponse, SecurityStatus } from "./types/api";

const PortalHubPage = lazy(() => import("./pages/PortalHubPage").then((m) => ({ default: m.PortalHubPage })));

const DashboardPage = lazy(() => import("./pages/DashboardPage").then((m) => ({ default: m.DashboardPage })));
const MatchingLabPage = lazy(() => import("./pages/MatchingLabPage").then((m) => ({ default: m.MatchingLabPage })));
const ComparePage = lazy(() => import("./pages/ComparePage").then((m) => ({ default: m.ComparePage })));
const DataStudioPage = lazy(() => import("./pages/DataStudioPage").then((m) => ({ default: m.DataStudioPage })));
const AiIntelligencePage = lazy(() => import("./pages/AiIntelligencePage").then((m) => ({ default: m.AiIntelligencePage })));
const CareerPage = lazy(() => import("./pages/CareerPage").then((m) => ({ default: m.CareerPage })));
const StudentViewPage = lazy(() => import("./pages/StudentViewPage").then((m) => ({ default: m.StudentViewPage })));
const OpeningViewPage = lazy(() => import("./pages/OpeningViewPage").then((m) => ({ default: m.OpeningViewPage })));
const SqlConsolePage = lazy(() => import("./pages/SqlConsolePage").then((m) => ({ default: m.SqlConsolePage })));
const ManualOverridePage = lazy(() => import("./pages/ManualOverridePage").then((m) => ({ default: m.ManualOverridePage })));
const SecurityAuditPage = lazy(() => import("./pages/SecurityAuditPage").then((m) => ({ default: m.SecurityAuditPage })));
const AdminRolesPage = lazy(() => import("./pages/AdminRolesPage").then((m) => ({ default: m.AdminRolesPage })));
const ExportPage = lazy(() => import("./pages/ExportPage").then((m) => ({ default: m.ExportPage })));

const VALID_PAGES: ReadonlySet<string> = new Set([
  "portals", "dashboard", "career", "matching-lab", "compare", "data-studio", "ai-hub",
  "students", "openings", "sql-console", "overrides", "security", "admin-roles", "export",
]);

function parseHashState(): { portal: PortalId | null; page: PageId; careerTab: CareerTabId } {
  const hash = window.location.hash.replace(/^#/, "").trim();
  if (hash.startsWith("portal/")) {
    const parts = hash.slice("portal/".length).split("/");
    const pid = parts[0] || "";
    if (isPortalId(pid)) {
      const cfg = PORTALS[pid];
      const requestedTab = parts[1];
      if (requestedTab && cfg.allowedCareerTabs.includes(requestedTab as CareerTabId)) {
        return { portal: pid, page: "career", careerTab: requestedTab as CareerTabId };
      }
      if (requestedTab && VALID_PAGES.has(requestedTab)) {
        return { portal: pid, page: requestedTab as PageId, careerTab: cfg.defaultCareerTab ?? "ats" };
      }
      return { portal: pid, page: cfg.defaultPage, careerTab: cfg.defaultCareerTab ?? "ats" };
    }
  }
  // Never interfere with Supabase auth callback hashes like #access_token=...
  if (VALID_PAGES.has(hash)) {
    return { portal: null, page: hash as PageId, careerTab: "ats" };
  }
  return { portal: null, page: "portals", careerTab: "ats" };
}

function AppShell() {
  const { session, profile } = useAuth();
  const initial = parseHashState();
  const [activePortalId, setActivePortalId] = useState<PortalId | null>(initial.portal);
  const [page, setPageState] = useState<PageId>(initial.page);
  const [careerTab, setCareerTabState] = useState<CareerTabId>(initial.careerTab);

  const activePortal = activePortalId ? PORTALS[activePortalId] : null;
  const signedIn = Boolean(session);
  const portalBlocked =
    activePortalId !== null && !canAccessPortal(activePortalId, profile?.role, signedIn);

  const syncHash = useCallback((pid: PortalId | null, nextPage: PageId, nextCareerTab?: CareerTabId) => {
    if (window.location.hash.includes("access_token=")) return;
    if (pid) {
      const seg = nextPage === "career" && nextCareerTab ? nextCareerTab : nextPage;
      window.history.replaceState(null, "", `#portal/${pid}/${seg}`);
    } else {
      window.history.replaceState(null, "", `#${nextPage}`);
    }
  }, []);

  const openPortalHub = useCallback(() => {
    setActivePortalId(null);
    setPageState("portals");
    syncHash(null, "portals");
  }, [syncHash]);

  const selectPortal = useCallback((pid: PortalId) => {
    const cfg = PORTALS[pid];
    const nextTab = cfg.defaultCareerTab ?? "ats";
    setActivePortalId(pid);
    setPageState(cfg.defaultPage);
    setCareerTabState(nextTab);
    syncHash(pid, cfg.defaultPage, nextTab);
  }, [syncHash]);

  const setPage = useCallback((next: PageId) => {
    if (next === "portals") {
      openPortalHub();
      return;
    }
    setPageState(next);
    syncHash(activePortalId, next, careerTab);
  }, [activePortalId, careerTab, openPortalHub, syncHash]);

  const setCareerTab = useCallback((nextTab: CareerTabId) => {
    setCareerTabState(nextTab);
    setPageState("career");
    syncHash(activePortalId, "career", nextTab);
  }, [activePortalId, syncHash]);

  const selectPortalItem = useCallback((item: PortalNavItem) => {
    setPageState(item.page);
    if (item.careerTab) {
      setCareerTabState(item.careerTab);
      syncHash(activePortalId, item.page, item.careerTab);
    } else {
      syncHash(activePortalId, item.page);
    }
  }, [activePortalId, syncHash]);

  useEffect(() => {
    const onHash = () => {
      const parsed = parseHashState();
      setActivePortalId(parsed.portal);
      setPageState(parsed.page);
      setCareerTabState(parsed.careerTab);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  const [category, setCategory] = useState<CategoryKind>("PLACEMENT");
  const [algorithm, setAlgorithm] = useState<AlgorithmName>("MinCostMaxFlow");
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    const saved = localStorage.getItem("allociq-theme-v2");
    return saved ? saved === "dark" : false;
  });
  const [selectedStudentId, setSelectedStudentId] = useState<number | null>(null);
  const [selectedOpeningId, setSelectedOpeningId] = useState<number | null>(null);
  const [dataVersion, setDataVersion] = useState(0);
  const [institutionData, setInstitutionData] = useState<InstitutionResponse | null>(null);
  const [securityStatus, setSecurityStatus] = useState<SecurityStatus | null>(null);
  const [collegeModalOpen, setCollegeModalOpen] = useState(false);

  const loadInstitution = useCallback(async () => {
    try {
      const [instRes, secRes] = await Promise.all([
        api.getInstitution(),
        api.getSecurityStatus(),
      ]);
      setInstitutionData(instRes);
      setSecurityStatus(secRes);
    } catch {
      // Non-fatal on boot; Layout uses sensible defaults until loaded.
    }
  }, []);

  useEffect(() => {
    void loadInstitution();
  }, [loadInstitution, dataVersion]);

  useEffect(() => {
    const root = document.documentElement;
    if (darkMode) {
      root.classList.add("dark");
      localStorage.setItem("allociq-theme-v2", "dark");
    } else {
      root.classList.remove("dark");
      localStorage.setItem("allociq-theme-v2", "light");
    }
  }, [darkMode]);

  return (
    <ToastProvider>
      <Layout
        activePage={page}
        onNavigate={setPage}
        activePortal={activePortal}
        activeCareerTab={careerTab}
        onSelectPortalItem={selectPortalItem}
        onOpenPortalHub={openPortalHub}
        category={category}
        onCategoryChange={setCategory}
        darkMode={darkMode}
        onToggleTheme={() => setDarkMode((d) => !d)}
        institution={institutionData?.institution}
        onOpenCollegeModal={() => setCollegeModalOpen(true)}
        securityStatus={securityStatus}
        userRole={profile?.role ?? null}
        onOpenAuth={() => selectPortal(signedIn ? getDefaultPortalForRole(profile?.role) : "student")}
      >
        <ErrorBoundary key={`${activePortalId ?? "hub"}-${page}-${dataVersion}`}>
          <Suspense fallback={<LoadingState label="Loading screen…" />}>
            {portalBlocked && activePortal ? (
              <div className="space-y-4">
                <Card className="p-6 space-y-3">
                  <div className="flex items-start gap-3">
                    <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600 dark:text-amber-400" />
                    <div className="space-y-1">
                      <h2 className="text-base font-semibold text-zinc-950 dark:text-zinc-50">
                        {activePortal.title} — {signedIn ? "Role Access Restricted" : "Sign In Required"}
                      </h2>
                      <p className="text-xs text-zinc-600 dark:text-zinc-400">
                        {signedIn
                          ? `Your account role (${profile?.role ?? "student"}) does not have access to this portal. Allowed roles: ${activePortal.allowedRoles.join(", ")}. Backend APIs and PostgreSQL RLS enforce the same boundary.`
                          : `Sign in with an authorized ${activePortal.allowedRoles.join(" / ")} account to enter the ${activePortal.title}. HR verification and institutional roles are granted only by an administrator.`}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {signedIn && (
                      <button
                        type="button"
                        onClick={() => selectPortal(getDefaultPortalForRole(profile?.role))}
                        className="rounded-lg bg-zinc-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900"
                      >
                        Go to My Portal ({PORTALS[getDefaultPortalForRole(profile?.role)].shortTitle})
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={openPortalHub}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-300 px-3.5 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-200 dark:hover:bg-zinc-800"
                    >
                      <ArrowLeft className="h-3.5 w-3.5" />
                      All Portals
                    </button>
                  </div>
                </Card>
                {!signedIn && <AuthPanel />}
              </div>
            ) : (
              <>
                {page === "portals" && (
                  <PortalHubPage
                    onSelectPortal={selectPortal}
                    onOpenPublicPage={(p) => {
                      setActivePortalId(null);
                      setPageState(p);
                      syncHash(null, p);
                    }}
                    collegeName={institutionData?.institution.college_name}
                    academicCycle={institutionData?.institution.academic_cycle}
                  />
                )}
                {page === "dashboard" && (
              <DashboardPage
                category={category}
                algorithm={algorithm}
                onAlgorithmChange={setAlgorithm}
                onSelectStudent={(sid) => {
                  setSelectedStudentId(sid);
                  setPage("students");
                }}
                onSelectOpening={(oid) => {
                  setSelectedOpeningId(oid);
                  setPage("openings");
                }}
                onOpenLab={() => setPage("matching-lab")}
                onOpenDataStudio={() => setPage("data-studio")}
                institution={institutionData?.institution}
                onOpenCollegeModal={() => setCollegeModalOpen(true)}
              />
            )}
            {page === "matching-lab" && (
              <MatchingLabPage
                category={category}
                algorithm={algorithm}
                onAlgorithmChange={setAlgorithm}
              />
            )}
            {page === "career" && (
              <CareerPage
                controlledTab={activePortal ? careerTab : undefined}
                onTabChange={activePortal ? setCareerTab : undefined}
                allowedTabs={activePortal ? activePortal.allowedCareerTabs : undefined}
              />
            )}
            {page === "compare" && <ComparePage category={category} />}
            {page === "data-studio" && (
              <DataStudioPage onDataReloaded={() => setDataVersion((v) => v + 1)} />
            )}
            {page === "ai-hub" && (
              <AiIntelligencePage
                category={category}
                onSelectStudent={(sid) => {
                  setSelectedStudentId(sid);
                  setPage("students");
                }}
                onSelectOpening={(oid) => {
                  setSelectedOpeningId(oid);
                  setPage("openings");
                }}
              />
            )}
            {page === "students" && (
              <StudentViewPage
                category={category}
                initialStudentId={selectedStudentId}
                institution={institutionData?.institution}
                availableBranches={institutionData?.stats.branches}
              />
            )}
            {page === "openings" && (
              <OpeningViewPage
                category={category}
                algorithm={algorithm}
                onAlgorithmChange={setAlgorithm}
                initialOpeningId={selectedOpeningId}
                onSelectStudent={(sid) => {
                  setSelectedStudentId(sid);
                  setPage("students");
                }}
              />
            )}
            {page === "sql-console" && <SqlConsolePage />}
            {page === "overrides" && (
              <ManualOverridePage
                category={category}
                algorithm={algorithm}
                onAlgorithmChange={setAlgorithm}
              />
            )}
            {page === "security" && (
              <SecurityAuditPage onSecurityChanged={setSecurityStatus} onOpenAuth={() => setPage("career")} />
            )}
            {page === "admin-roles" && <AdminRolesPage />}
                {page === "export" && (
                  <ExportPage algorithm={algorithm} onAlgorithmChange={setAlgorithm} onOpenAuth={() => setPage("career")} />
                )}
              </>
            )}
          </Suspense>
        </ErrorBoundary>
      </Layout>
      <CollegeModal
        open={collegeModalOpen}
        data={institutionData}
        onClose={() => setCollegeModalOpen(false)}
        onUpdated={(next, reloaded) => {
          setInstitutionData(next);
          if (reloaded) setDataVersion((v) => v + 1);
        }}
        onOpenDataStudio={() => setPage("data-studio")}
      />
    </ToastProvider>
  );
}

export function App() {
  return (
    <AuthProvider>
      <AppShell />
    </AuthProvider>
  );
}

export default App;
