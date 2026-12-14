import { useCallback, useEffect, useState } from "react";
import { api } from "./api/client";
import { CollegeModal } from "./components/CollegeModal";
import { Layout, type PageId } from "./components/Layout";
import { ToastProvider } from "./components/Toast";
import { AuthProvider, useAuth } from "./contexts/AuthContext";
import { AdminRolesPage } from "./pages/AdminRolesPage";
import { AiIntelligencePage } from "./pages/AiIntelligencePage";
import { CareerPage } from "./pages/CareerPage";
import { ComparePage } from "./pages/ComparePage";
import { DashboardPage } from "./pages/DashboardPage";
import { DataStudioPage } from "./pages/DataStudioPage";
import { ExportPage } from "./pages/ExportPage";
import { ManualOverridePage } from "./pages/ManualOverridePage";
import { MatchingLabPage } from "./pages/MatchingLabPage";
import { OpeningViewPage } from "./pages/OpeningViewPage";
import { SecurityAuditPage } from "./pages/SecurityAuditPage";
import { SqlConsolePage } from "./pages/SqlConsolePage";
import { StudentViewPage } from "./pages/StudentViewPage";
import type { AlgorithmName, CategoryKind, InstitutionResponse, SecurityStatus } from "./types/api";

function AppShell() {
  const { profile } = useAuth();
  const [page, setPage] = useState<PageId>("dashboard");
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
        <div key={`${page}-${dataVersion}`}>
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
            <SecurityAuditPage onSecurityChanged={setSecurityStatus} />
          )}
          {page === "admin-roles" && <AdminRolesPage />}
          {page === "export" && (
            <ExportPage algorithm={algorithm} onAlgorithmChange={setAlgorithm} />
          )}
        </div>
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
