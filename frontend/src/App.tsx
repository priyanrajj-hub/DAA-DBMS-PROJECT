import { Suspense, lazy, useCallback, useEffect, useState } from "react";
import { api } from "./api/client";
import { CollegeModal } from "./components/CollegeModal";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { Layout, type PageId } from "./components/Layout";
import { ToastProvider } from "./components/Toast";
import { LoadingState } from "./components/UiPrimitives";
import { AuthProvider, useAuth } from "./contexts/AuthContext";
import type { AlgorithmName, CategoryKind, InstitutionResponse, SecurityStatus } from "./types/api";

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
  "dashboard", "career", "matching-lab", "compare", "data-studio", "ai-hub",
  "students", "openings", "sql-console", "overrides", "security", "admin-roles", "export",
]);

function readInitialPage(): PageId {
  const hash = window.location.hash.replace(/^#/, "").trim();
  // Never interfere with Supabase auth callback hashes like #access_token=...
  if (VALID_PAGES.has(hash)) return hash as PageId;
  return "dashboard";
}

function AppShell() {
  const { profile } = useAuth();
  const [page, setPageState] = useState<PageId>(readInitialPage);
  const setPage = useCallback((next: PageId) => {
    setPageState(next);
    if (!window.location.hash.includes("access_token=")) {
      window.history.replaceState(null, "", `#${next}`);
    }
  }, []);

  useEffect(() => {
    const onHash = () => {
      const hash = window.location.hash.replace(/^#/, "").trim();
      if (VALID_PAGES.has(hash)) setPageState(hash as PageId);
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
        category={category}
        onCategoryChange={setCategory}
        darkMode={darkMode}
        onToggleTheme={() => setDarkMode((d) => !d)}
        institution={institutionData?.institution}
        onOpenCollegeModal={() => setCollegeModalOpen(true)}
        securityStatus={securityStatus}
        userRole={profile?.role ?? null}
        onOpenAuth={() => setPage("career")}
      >
        <ErrorBoundary key={`${page}-${dataVersion}`}>
          <Suspense fallback={<LoadingState label="Loading screen…" />}>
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
            {page === "career" && <CareerPage />}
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
