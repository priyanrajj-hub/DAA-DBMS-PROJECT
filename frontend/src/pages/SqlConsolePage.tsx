import { useCallback, useEffect, useState } from "react";
import { Database, Lock, Play, Table2 } from "lucide-react";
import { api } from "../api/client";
import { Badge, Card, EmptyState, ErrorState, LoadingState } from "../components/UiPrimitives";

export function SqlConsolePage() {
  const [queries, setQueries] = useState<{ id: string; title: string; sql: string }[]>([]);
  const [schemaObjects, setSchemaObjects] = useState<{ type: string; name: string }[]>([]);
  const [sql, setSql] = useState("");
  const [activeQueryId, setActiveQueryId] = useState<string | null>(null);
  const [result, setResult] = useState<{
    columns: string[];
    rows: unknown[][];
    row_count: number;
    truncated: boolean;
    runtime_ms: number;
  } | null>(null);
  const [execError, setExecError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);

  const runSql = useCallback(async (statement: string) => {
    setRunning(true);
    setExecError(null);
    try {
      const res = await api.executeSql(statement);
      setResult(res);
    } catch (err) {
      setResult(null);
      setExecError(err instanceof Error ? err.message : "Query execution failed.");
    } finally {
      setRunning(false);
    }
  }, []);

  useEffect(() => {
    setLoading(true);
    void api
      .getSqlPresets()
      .then((res) => {
        setQueries(res.queries);
        setSchemaObjects(res.schema_objects);
        if (res.queries.length > 0) {
          const defaultQ = res.queries.find((q) => q.id === "Q8") ?? res.queries[0];
          setSql(defaultQ.sql);
          setActiveQueryId(defaultQ.id);
          void runSql(defaultQ.sql);
        }
      })
      .catch((err) => setExecError(err instanceof Error ? err.message : "Failed to load SQL presets."))
      .finally(() => setLoading(false));
  }, [runSql]);

  if (loading) return <LoadingState label="Loading prepared SQL report queries..." />;

  return (
    <div className="space-y-6">
      {/* 10 Prepared Report Queries */}
      <Card className="p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              10 Prepared Nested / Correlated SQL Report Queries
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Click any query to load and execute it against <code className="font-mono">data/placement.db</code>
            </p>
          </div>
          <Badge tone="emerald">
            <Lock className="h-3 w-3" /> Read-Only Authorizer Enforced
          </Badge>
        </div>

        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-5">
          {queries.map((q) => {
            const active = activeQueryId === q.id;
            return (
              <button
                key={q.id}
                type="button"
                onClick={() => {
                  setActiveQueryId(q.id);
                  setSql(q.sql);
                  void runSql(q.sql);
                }}
                className={`rounded-xl border p-2.5 text-left transition ${
                  active
                    ? "border-indigo-500 bg-indigo-500/10"
                    : "border-slate-200 hover:border-indigo-500/40 dark:border-slate-800"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-mono text-xs font-bold text-indigo-600 dark:text-indigo-400">
                    {q.id}
                  </span>
                </div>
                <p className="mt-1 line-clamp-2 text-[11px] leading-snug text-slate-600 dark:text-slate-300">
                  {q.title}
                </p>
              </button>
            );
          })}
        </div>
      </Card>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* SQL Editor & Results */}
        <div className="space-y-4 lg:col-span-9">
          <Card className="p-4">
            <div className="mb-2 flex items-center justify-between">
              <label htmlFor="sql-editor" className="text-xs font-bold text-slate-700 dark:text-slate-200">
                Read-Only SELECT Console
              </label>
              <span className="text-[11px] text-slate-400">Ctrl+Enter / Cmd+Enter to run</span>
            </div>
            <textarea
              id="sql-editor"
              value={sql}
              onChange={(e) => {
                setSql(e.target.value);
                setActiveQueryId(null);
              }}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
                  e.preventDefault();
                  void runSql(sql);
                }
              }}
              rows={7}
              spellCheck={false}
              className="w-full rounded-xl border border-slate-200 bg-slate-950 p-3.5 font-mono text-xs leading-relaxed text-emerald-300 focus:border-indigo-500 focus:outline-none dark:border-slate-700"
            />
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap gap-1.5">
                {["v_candidate_edges", "v_final_allocation", "v_opening_fill_rate", "v_algo_comparison"].map(
                  (viewName) => (
                    <button
                      key={viewName}
                      type="button"
                      onClick={() => {
                        const q = `SELECT * FROM ${viewName} LIMIT 50;`;
                        setSql(q);
                        setActiveQueryId(null);
                        void runSql(q);
                      }}
                      className="rounded-lg border border-slate-200 px-2 py-1 font-mono text-[11px] text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                    >
                      {viewName}
                    </button>
                  )
                )}
              </div>
              <button
                type="button"
                disabled={running}
                onClick={() => void runSql(sql)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500 disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" />
                {running ? "Executing..." : "Run Query"}
              </button>
            </div>
          </Card>

          {execError && <ErrorState message={execError} />}

          {result && (
            <Card className="overflow-hidden">
              <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <Table2 className="h-4 w-4 text-emerald-500" />
                  <span className="text-xs font-bold">
                    {result.row_count} row(s){result.truncated ? " (capped at 500)" : ""}
                  </span>
                </div>
                <Badge tone="cyan">{result.runtime_ms} ms</Badge>
              </div>
              {result.rows.length === 0 ? (
                <div className="p-6">
                  <EmptyState title="Query returned 0 rows" />
                </div>
              ) : (
                <div className="max-h-[420px] overflow-auto">
                  <table className="w-full text-left text-xs">
                    <thead className="sticky top-0 bg-slate-100 font-mono text-[11px] text-slate-600 dark:bg-slate-900 dark:text-slate-300">
                      <tr>
                        {result.columns.map((col) => (
                          <th key={col} className="px-3.5 py-2.5 whitespace-nowrap">
                            {col}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-200 font-mono text-[11px] dark:divide-slate-800/80">
                      {result.rows.map((row, idx) => (
                        <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-900/40">
                          {row.map((val, cIdx) => (
                            <td key={cIdx} className="px-3.5 py-2 whitespace-nowrap">
                              {val === null ? <span className="text-slate-400">NULL</span> : String(val)}
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}
        </div>

        {/* Schema Catalog */}
        <Card className="p-4 lg:col-span-3">
          <div className="mb-3 flex items-center gap-2">
            <Database className="h-4 w-4 text-indigo-500" />
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-slate-300">
              3NF Tables & Views
            </h3>
          </div>
          <div className="max-h-[560px] space-y-1.5 overflow-y-auto">
            {schemaObjects.map((obj) => (
              <button
                key={obj.name}
                type="button"
                onClick={() => {
                  const q = `SELECT * FROM ${obj.name} LIMIT 30;`;
                  setSql(q);
                  setActiveQueryId(null);
                  void runSql(q);
                }}
                className="flex w-full items-center justify-between rounded-lg border border-slate-200 px-2.5 py-1.5 text-left text-xs hover:bg-slate-100 dark:border-slate-800 dark:hover:bg-slate-900"
              >
                <span className="truncate font-mono text-[11px]">{obj.name}</span>
                <Badge tone={obj.type === "view" ? "cyan" : "slate"} className="text-[10px] px-1.5 py-0">
                  {obj.type}
                </Badge>
              </button>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
