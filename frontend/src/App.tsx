import { useEffect, useState } from "react";
import { Layout, type PageId } from "./components/Layout";
import { ToastProvider } from "./components/Toast";
import { AiIntelligencePage } from "./pages/AiIntelligencePage";
import { ComparePage } from "./pages/ComparePage";
import { DashboardPage } from "./pages/DashboardPage";
import { DataStudioPage } from "./pages/DataStudioPage";
import { ExportPage } from "./pages/ExportPage";
import { ManualOverridePage } from "./pages/ManualOverridePage";
import { MatchingLabPage } from "./pages/MatchingLabPage";
import { OpeningViewPage } from "./pages/OpeningViewPage";
import { SqlConsolePage } from "./pages/SqlConsolePage";
import { StudentViewPage } from "./pages/StudentViewPage";
import type { AlgorithmName, CategoryKind } from "./types/api";

export function App() {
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
            />
          )}
          {page === "matching-lab" && (
            <MatchingLabPage
              category={category}
              algorithm={algorithm}
              onAlgorithmChange={setAlgorithm}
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
            <StudentViewPage category={category} initialStudentId={selectedStudentId} />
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
          {page === "export" && (
            <ExportPage algorithm={algorithm} onAlgorithmChange={setAlgorithm} />
          )}
        </div>
      </Layout>
    </ToastProvider>
  );
}

export default App;
