import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Background,
  BaseEdge,
  Controls,
  EdgeLabelRenderer,
  getBezierPath,
  Handle,
  MiniMap,
  Position,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Edge as FlowEdge,
  type EdgeProps,
  type Node as FlowNode,
  type NodeProps,
} from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  FastForward,
  GitCommitHorizontal,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Sparkles,
  Zap,
} from "lucide-react";
import { api } from "../api/client";
import { CompanyLogo } from "../components/CompanyLogo";
import { useToast } from "../components/Toast";
import {
  AlgorithmSelect,
  Badge,
  Card,
  ErrorState,
  LoadingState,
  SeatDots,
} from "../components/UiPrimitives";
import type {
  AlgorithmName,
  CategoryKind,
  FordFulkersonTraceResponse,
  MatchingGraphResponse,
} from "../types/api";

/* ---------- Custom React Flow Nodes & Animated Residual Edges ---------- */

interface TerminalData extends Record<string, unknown> {
  label: string;
  sublabel: string;
  kind: "source" | "sink";
}

function TerminalNode({ data }: NodeProps<FlowNode<TerminalData>>) {
  const isSource = data.kind === "source";
  return (
    <div
      className={`flex h-20 w-20 flex-col items-center justify-center rounded-2xl border-2 shadow-lg ${
        isSource
          ? "border-cyan-400 bg-cyan-950/90 text-cyan-50 shadow-cyan-500/20"
          : "border-emerald-400 bg-emerald-950/90 text-emerald-50 shadow-emerald-500/20"
      }`}
    >
      <Handle type="target" position={Position.Left} id="l-in" className="!bg-cyan-400 !w-2 !h-2" />
      <Handle type="source" position={Position.Right} id="r-out" className="!bg-cyan-400 !w-2 !h-2" />
      <span className="text-lg font-extrabold tracking-tight">{data.label}</span>
      <span className="text-[10px] font-mono opacity-80">{data.sublabel}</span>
    </div>
  );
}

interface StudentNodeData extends Record<string, unknown> {
  rollNo: string;
  name: string;
  branch: string;
  cgpa: number;
  matched: boolean;
  onActivePath: boolean;
  rerouted: boolean;
  newlyPlaced: boolean;
  selected: boolean;
  dimmed: boolean;
}

function StudentNode({ data }: NodeProps<FlowNode<StudentNodeData>>) {
  let border = "border-slate-300 dark:border-slate-700 bg-white dark:bg-[#11192b]";
  if (data.rerouted) {
    border =
      "border-amber-400 bg-amber-50 dark:bg-amber-950/80 ring-2 ring-amber-400/50 shadow-lg shadow-amber-500/20";
  } else if (data.newlyPlaced || data.onActivePath) {
    border =
      "border-cyan-400 bg-cyan-50 dark:bg-cyan-950/80 ring-2 ring-cyan-400/50 shadow-lg shadow-cyan-500/20";
  } else if (data.matched) {
    border = "border-emerald-500/70 bg-emerald-50/70 dark:bg-emerald-950/40";
  }
  if (data.selected) {
    border += " ring-2 ring-indigo-500";
  }

  return (
    <div
      className={`relative w-52 rounded-xl border px-3 py-2 text-left transition-all duration-200 ${border} ${
        data.dimmed ? "opacity-25" : "opacity-100"
      }`}
    >
      <Handle type="target" position={Position.Left} id="l-in" className="!bg-slate-400 !w-1.5 !h-1.5" />
      <Handle type="source" position={Position.Right} id="r-out" className="!bg-indigo-400 !w-2 !h-2" />
      <Handle type="target" position={Position.Right} id="r-in" className="!bg-amber-400 !w-1.5 !h-1.5" />
      <div className="flex items-center justify-between gap-1.5">
        <span className="truncate text-xs font-bold text-slate-900 dark:text-slate-100">
          {data.name}
        </span>
        {data.rerouted ? (
          <span className="rounded bg-amber-500 px-1.5 py-0.5 text-[9px] font-bold text-slate-950">
            REROUTED
          </span>
        ) : data.newlyPlaced ? (
          <span className="rounded bg-cyan-500 px-1.5 py-0.5 text-[9px] font-bold text-slate-950">
            +1 SEAT
          </span>
        ) : null}
      </div>
      <div className="mt-0.5 flex items-center justify-between text-[10px] text-slate-500 dark:text-slate-400">
        <span className="font-mono">
          {data.rollNo} · {data.branch}
        </span>
        <span className="font-mono font-semibold tabular-nums">CGPA {data.cgpa.toFixed(2)}</span>
      </div>
    </div>
  );
}

interface OpeningNodeData extends Record<string, unknown> {
  orgName: string;
  kind: string;
  logoUrl?: string | null;
  brandColor?: string | null;
  packageDisplay?: string | null;
  filled: number;
  capacity: number;
  minCgpa: number;
  onActivePath: boolean;
  selected: boolean;
  dimmed: boolean;
}

function OpeningNode({ data }: NodeProps<FlowNode<OpeningNodeData>>) {
  let border = "border-slate-300 dark:border-slate-700 bg-white dark:bg-[#11192b]";
  if (data.onActivePath) {
    border =
      "border-cyan-400 bg-cyan-50 dark:bg-cyan-950/80 ring-2 ring-cyan-400/50 shadow-lg shadow-cyan-500/20";
  } else if (data.filled >= data.capacity) {
    border = "border-emerald-500/70 bg-emerald-50/60 dark:bg-emerald-950/35";
  }
  if (data.selected) {
    border += " ring-2 ring-indigo-500";
  }

  return (
    <div
      className={`relative w-64 rounded-xl border px-3 py-2.5 text-left transition-all duration-200 ${border} ${
        data.dimmed ? "opacity-25" : "opacity-100"
      }`}
    >
      <Handle type="target" position={Position.Left} id="l-in" className="!bg-emerald-400 !w-2 !h-2" />
      <Handle type="source" position={Position.Left} id="l-out" className="!bg-amber-400 !w-1.5 !h-1.5" />
      <Handle type="source" position={Position.Right} id="r-out" className="!bg-emerald-400 !w-2 !h-2" />
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <CompanyLogo
            orgName={data.orgName}
            logoUrl={data.logoUrl}
            brandColor={data.brandColor}
            kind={data.kind}
            size="sm"
          />
          <span className="truncate text-xs font-bold text-slate-900 dark:text-slate-100">
            {data.orgName}
          </span>
        </div>
        <span className="shrink-0 font-mono text-[11px] font-bold tabular-nums text-emerald-600 dark:text-emerald-400">
          {data.filled}/{data.capacity}
        </span>
      </div>
      <div className="mt-1.5 flex items-center justify-between gap-2">
        <SeatDots filled={data.filled} capacity={data.capacity} highlight={data.onActivePath} />
        <span className="text-[10px] font-mono text-slate-400">
          {data.packageDisplay ? `${data.packageDisplay} · ` : ""}≥{data.minCgpa.toFixed(1)}
        </span>
      </div>
    </div>
  );
}

interface BipartiteEdgeData extends Record<string, unknown> {
  kind: "candidate" | "matched" | "path-forward" | "path-backward";
  label?: string;
  dimmed?: boolean;
}

function BipartiteEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  data,
}: EdgeProps<FlowEdge<BipartiteEdgeData>>) {
  const edgeKind = data?.kind ?? "candidate";
  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
    curvature: edgeKind === "path-backward" ? 0.38 : 0.25,
  });

  const stroke =
    edgeKind === "path-backward"
      ? "#f59e0b"
      : edgeKind === "path-forward"
        ? "#06b6d4"
        : edgeKind === "matched"
          ? "#10b981"
          : "#64748b";

  const strokeWidth =
    edgeKind === "path-backward" || edgeKind === "path-forward"
      ? 3.2
      : edgeKind === "matched"
        ? 2.2
        : 1;

  const opacity = data?.dimmed
    ? 0.06
    : edgeKind === "candidate"
      ? 0.16
      : 0.95;

  const animClass =
    edgeKind === "path-backward"
      ? "animate-flow-dash-reverse"
      : edgeKind === "path-forward"
        ? "animate-flow-dash"
        : "";

  return (
    <>
      <BaseEdge
        id={id}
        path={edgePath}
        style={{
          stroke,
          strokeWidth,
          opacity,
          filter:
            edgeKind === "path-forward"
              ? "drop-shadow(0 0 6px rgba(6, 182, 212, 0.7))"
              : edgeKind === "path-backward"
                ? "drop-shadow(0 0 6px rgba(245, 158, 11, 0.8))"
                : undefined,
        }}
        className={animClass}
      />
      {data?.label && (edgeKind === "path-forward" || edgeKind === "path-backward") && (
        <EdgeLabelRenderer>
          <div
            style={{
              transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
            }}
            className={`nodrag nopan pointer-events-none absolute rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-bold shadow-md ${
              edgeKind === "path-backward"
                ? "border-amber-400 bg-amber-950/95 text-amber-200"
                : "border-cyan-400 bg-cyan-950/95 text-cyan-200"
            }`}
          >
            {data.label}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

const NODE_TYPES = {
  terminal: TerminalNode,
  student: StudentNode,
  opening: OpeningNode,
};

const EDGE_TYPES = {
  bipartite: BipartiteEdge,
};

/* ---------- Matching Lab Hero Screen ---------- */

export function MatchingLabPage({
  category,
  algorithm,
  onAlgorithmChange,
}: {
  category: CategoryKind;
  algorithm: AlgorithmName;
  onAlgorithmChange: (alg: AlgorithmName) => void;
}) {
  const { pushToast } = useToast();
  const [graphData, setGraphData] = useState<MatchingGraphResponse | null>(null);
  const [traceData, setTraceData] = useState<FordFulkersonTraceResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Step-through mode state
  const [stepMode, setStepMode] = useState(false);
  const [stepIdx, setStepIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speedMs, setSpeedMs] = useState(900);

  // Graph filter / focus controls
  const [showAllStudents, setShowAllStudents] = useState(false);
  const [focusActivePath, setFocusActivePath] = useState(true);
  const [showTerminals, setShowTerminals] = useState(true);
  const [selectedNode, setSelectedNode] = useState<{ kind: "student" | "opening"; id: number } | null>(null);
  const timerRef = useRef<number | null>(null);

  const loadGraph = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const g = await api.getMatchingGraph(category, algorithm);
      setGraphData(g);
      setSelectedNode(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load bipartite graph.");
    } finally {
      setLoading(false);
    }
  }, [category, algorithm]);

  useEffect(() => {
    void loadGraph();
  }, [loadGraph]);

  // Reset step mode cleanly when switching category
  useEffect(() => {
    setPlaying(false);
    setTraceData(null);
    setStepIdx(0);
    if (stepMode) {
      void api.getFordFulkersonTrace(category).then((t) => {
        setTraceData(t);
        setStepIdx(Math.min(1, t.total_steps));
      });
    }
  }, [category, stepMode]);

  // Playback interval for Step-Through mode
  useEffect(() => {
    if (!playing || !traceData) return;
    timerRef.current = window.setInterval(() => {
      setStepIdx((prev) => {
        if (prev >= traceData.total_steps) {
          setPlaying(false);
          return prev;
        }
        return prev + 1;
      });
    }, speedMs);
    return () => {
      if (timerRef.current) window.clearInterval(timerRef.current);
    };
  }, [playing, speedMs, traceData]);

  const handleRunAlgorithm = async () => {
    setRunning(true);
    try {
      const updated = await api.runAlgorithm(category, algorithm);
      setGraphData(updated);
      pushToast(
        "success",
        `${algorithm} executed on ${category}`,
        `Matched ${updated.run?.matched ?? 0} students in ${updated.run?.runtime_ms?.toFixed(3) ?? "0"} ms.`
      );
      if (stepMode) {
        const trace = await api.getFordFulkersonTrace(category);
        setTraceData(trace);
        setStepIdx(0);
      }
    } catch (err) {
      pushToast("error", "Run failed", err instanceof Error ? err.message : "Algorithm run failed");
    } finally {
      setRunning(false);
    }
  };

  const enterStepMode = async () => {
    onAlgorithmChange("FordFulkerson");
    setStepMode(true);
    setPlaying(false);
    try {
      const trace = await api.getFordFulkersonTrace(category);
      setTraceData(trace);
      setStepIdx(Math.min(1, trace.total_steps));
    } catch (err) {
      pushToast("error", "Failed to load step trace", err instanceof Error ? err.message : "Trace error");
    }
  };

  const jumpToNextReroute = () => {
    if (!traceData) return;
    const next = traceData.steps.find((s) => s.step > stepIdx && s.rerouted_students.length > 0);
    if (next) {
      setPlaying(false);
      setStepIdx(next.step);
    } else {
      const first = traceData.steps.find((s) => s.rerouted_students.length > 0);
      if (first) {
        setPlaying(false);
        setStepIdx(first.step);
      } else {
        pushToast("info", "No backward re-routing steps", "This category achieved max flow without needing backward residual edges.");
      }
    }
  };

  const activeStep = stepMode && traceData ? traceData.steps[stepIdx] ?? traceData.steps[0] : null;

  // Build React Flow nodes & edges cleanly from either static run or active step
  const { flowNodes, flowEdges } = useMemo(() => {
    if (!graphData) return { flowNodes: [] as FlowNode[], flowEdges: [] as FlowEdge[] };

    const activeAssign: Record<number, number> = {};
    if (activeStep) {
      for (const [k, v] of Object.entries(activeStep.assign)) {
        activeAssign[Number(k)] = Number(v);
      }
    } else {
      for (const st of graphData.students) {
        if (st.matched_opening_id !== null) activeAssign[st.student_id] = st.matched_opening_id;
      }
    }

    const activeLoads: Record<number, number> = {};
    for (const op of graphData.openings) activeLoads[op.opening_id] = 0;
    for (const oid of Object.values(activeAssign)) {
      activeLoads[oid] = (activeLoads[oid] ?? 0) + 1;
    }

    const pathStudentSet = new Set<number>();
    const pathOpeningSet = new Set<number>();
    const reroutedSet = new Set<number>(activeStep?.rerouted_students.map((r) => r.student_id) ?? []);
    const newlyPlacedSet = new Set<number>(activeStep?.newly_placed_students ?? []);
    const activeEdgeLookup = new Map<string, { isBackward: boolean; label: string }>();

    if (activeStep) {
      for (const pn of activeStep.path_nodes) {
        if (pn.kind === "student") pathStudentSet.add(pn.id);
        if (pn.kind === "opening") pathOpeningSet.add(pn.id);
      }
      for (const pe of activeStep.path_edges) {
        const key = `${pe.from_kind}-${pe.from_id}->${pe.to_kind}-${pe.to_id}`;
        const label = pe.is_backward
          ? `rev: ${pe.residual_before}->${pe.residual_after} (reroute)`
          : `cap: ${pe.residual_before}->${pe.residual_after}`;
        activeEdgeLookup.set(key, { isBackward: pe.is_backward, label });
      }
    }

    // Decide which students & openings to render so canvas stays crisp and legible
    const eligibleStudents = graphData.students.filter(
      (s) => s.eligible_edges > 0 || activeAssign[s.student_id] !== undefined
    );
    const isFocusedPathView = Boolean(
      stepMode && focusActivePath && !showAllStudents && activeStep && activeStep.path_nodes.length > 0
    );

    let visibleOpenings = graphData.openings;
    let visibleStudents = eligibleStudents;

    if (isFocusedPathView) {
      // Keep active path students + a few students already seated at the active openings, plus active openings
      const neighborStudents = new Set<number>(pathStudentSet);
      for (const e of graphData.edges) {
        if (pathOpeningSet.has(e.opening_id) && activeAssign[e.student_id] === e.opening_id) {
          neighborStudents.add(e.student_id);
        }
      }
      visibleStudents = eligibleStudents.filter((s) => neighborStudents.has(s.student_id)).slice(0, 12);
      const visibleSidsTmp = new Set(visibleStudents.map((s) => s.student_id));
      const relevantOpenings = new Set<number>(pathOpeningSet);
      for (const e of graphData.edges) {
        if (visibleSidsTmp.has(e.student_id) && activeAssign[e.student_id] === e.opening_id) {
          relevantOpenings.add(e.opening_id);
        }
      }
      visibleOpenings = graphData.openings.filter((o) => relevantOpenings.has(o.opening_id));
    } else if (!showAllStudents) {
      const important = eligibleStudents.filter(
        (s) =>
          pathStudentSet.has(s.student_id) ||
          activeAssign[s.student_id] !== undefined ||
          (selectedNode?.kind === "student" && selectedNode.id === s.student_id)
      );
      const capped = important.slice(0, 18);
      const extras = eligibleStudents.filter((s) => !capped.includes(s)).slice(0, Math.max(0, 18 - capped.length));
      visibleStudents = [...capped, ...extras].sort((a, b) => a.student_id - b.student_id);
      if (visibleStudents.length === 0) visibleStudents = eligibleStudents.slice(0, 16);
    }

    const visibleStudentIds = new Set(visibleStudents.map((s) => s.student_id));
    const visibleOpeningIds = new Set(visibleOpenings.map((o) => o.opening_id));
    const openings = visibleOpenings;

    const studentGap = 76;
    const studentSpan = Math.max(1, visibleStudents.length) * studentGap;
    const openingGap = Math.max(88, studentSpan / Math.max(1, openings.length));

    const nodes: FlowNode[] = [];
    const midY = studentSpan / 2;

    if (showTerminals) {
      nodes.push({
        id: "S",
        type: "terminal",
        position: { x: 10, y: midY - 40 },
        data: {
          label: "S",
          sublabel: "Source (cap=1)",
          kind: "source",
        } satisfies TerminalData,
      });
      nodes.push({
        id: "T",
        type: "terminal",
        position: { x: 1040, y: midY - 40 },
        data: {
          label: "T",
          sublabel: activeStep ? `Flow ${activeStep.flow}` : `Matched ${Object.keys(activeAssign).length}`,
          kind: "sink",
        } satisfies TerminalData,
      });
    }

    visibleStudents.forEach((st, idx) => {
      const isConnectedToSelected =
        !selectedNode ||
        (selectedNode.kind === "student" && selectedNode.id === st.student_id) ||
        (selectedNode.kind === "opening" &&
          graphData.edges.some((e) => e.student_id === st.student_id && e.opening_id === selectedNode.id));
      nodes.push({
        id: `student-${st.student_id}`,
        type: "student",
        position: { x: 190, y: idx * studentGap },
        data: {
          rollNo: st.roll_no,
          name: st.name,
          branch: st.branch,
          cgpa: st.cgpa,
          matched: activeAssign[st.student_id] !== undefined,
          onActivePath: pathStudentSet.has(st.student_id),
          rerouted: reroutedSet.has(st.student_id),
          newlyPlaced: newlyPlacedSet.has(st.student_id),
          selected: selectedNode?.kind === "student" && selectedNode.id === st.student_id,
          dimmed: Boolean(selectedNode && !isConnectedToSelected),
        } satisfies StudentNodeData,
      });
    });

    openings.forEach((op, idx) => {
      const isConnectedToSelected =
        !selectedNode ||
        (selectedNode.kind === "opening" && selectedNode.id === op.opening_id) ||
        (selectedNode.kind === "student" &&
          graphData.edges.some((e) => e.opening_id === op.opening_id && e.student_id === selectedNode.id));
      nodes.push({
        id: `opening-${op.opening_id}`,
        type: "opening",
        position: { x: 700, y: idx * openingGap + 12 },
        data: {
          orgName: op.org_name,
          kind: op.kind,
          logoUrl: op.logo_url,
          brandColor: op.brand_color,
          packageDisplay: op.package_display,
          filled: activeLoads[op.opening_id] ?? 0,
          capacity: op.capacity,
          minCgpa: op.min_cgpa,
          onActivePath: pathOpeningSet.has(op.opening_id),
          selected: selectedNode?.kind === "opening" && selectedNode.id === op.opening_id,
          dimmed: Boolean(selectedNode && !isConnectedToSelected),
        } satisfies OpeningNodeData,
      });
    });

    const edges: FlowEdge[] = [];

    // Middle bipartite edges
    for (const e of graphData.edges) {
      if (!visibleStudentIds.has(e.student_id) || !visibleOpeningIds.has(e.opening_id)) continue;
      const fwdKey = `student-${e.student_id}->opening-${e.opening_id}`;
      const revKey = `opening-${e.opening_id}->student-${e.student_id}`;
      const fwdActive = activeEdgeLookup.get(fwdKey);
      const revActive = activeEdgeLookup.get(revKey);
      const isMatched = activeAssign[e.student_id] === e.opening_id;

      const dimmed = Boolean(
        selectedNode &&
          ((selectedNode.kind === "student" && selectedNode.id !== e.student_id) ||
            (selectedNode.kind === "opening" && selectedNode.id !== e.opening_id))
      );

      if (revActive) {
        edges.push({
          id: `rev-${e.student_id}-${e.opening_id}`,
          source: `opening-${e.opening_id}`,
          sourceHandle: "l-out",
          target: `student-${e.student_id}`,
          targetHandle: "r-in",
          type: "bipartite",
          zIndex: 30,
          data: {
            kind: "path-backward",
            label: revActive.label,
            dimmed: false,
          } satisfies BipartiteEdgeData,
        });
      } else {
        edges.push({
          id: `edge-${e.student_id}-${e.opening_id}`,
          source: `student-${e.student_id}`,
          sourceHandle: "r-out",
          target: `opening-${e.opening_id}`,
          targetHandle: "l-in",
          type: "bipartite",
          zIndex: fwdActive ? 25 : isMatched ? 15 : 1,
          data: {
            kind: fwdActive ? "path-forward" : isMatched ? "matched" : "candidate",
            label: fwdActive?.label,
            dimmed,
          } satisfies BipartiteEdgeData,
        });
      }
    }

    // Virtual S -> student and opening -> T edges when terminals are displayed
    if (showTerminals) {
      for (const st of visibleStudents) {
        const key = `source-0->student-${st.student_id}`;
        const active = activeEdgeLookup.get(key);
        const isMatched = activeAssign[st.student_id] !== undefined;
        if (!active && !isMatched && visibleStudents.length > 35) continue;
        edges.push({
          id: `s-${st.student_id}`,
          source: "S",
          sourceHandle: "r-out",
          target: `student-${st.student_id}`,
          targetHandle: "l-in",
          type: "bipartite",
          zIndex: active ? 25 : 2,
          data: {
            kind: active ? "path-forward" : isMatched ? "matched" : "candidate",
            label: active?.label,
            dimmed: Boolean(selectedNode && !(selectedNode.kind === "student" && selectedNode.id === st.student_id)),
          } satisfies BipartiteEdgeData,
        });
      }

      for (const op of openings) {
        const key = `opening-${op.opening_id}->sink-0`;
        const active = activeEdgeLookup.get(key);
        const load = activeLoads[op.opening_id] ?? 0;
        edges.push({
          id: `t-${op.opening_id}`,
          source: `opening-${op.opening_id}`,
          sourceHandle: "r-out",
          target: "T",
          targetHandle: "l-in",
          type: "bipartite",
          zIndex: active ? 25 : load > 0 ? 10 : 1,
          data: {
            kind: active ? "path-forward" : load > 0 ? "matched" : "candidate",
            label: active?.label,
            dimmed: Boolean(selectedNode && !(selectedNode.kind === "opening" && selectedNode.id === op.opening_id)),
          } satisfies BipartiteEdgeData,
        });
      }
    }

    return { flowNodes: nodes, flowEdges: edges };
  }, [graphData, activeStep, stepMode, focusActivePath, showAllStudents, showTerminals, selectedNode]);

  if (loading) return <LoadingState label="Constructing bipartite flow network..." />;
  if (error || !graphData) return <ErrorState message={error ?? "No graph data"} onRetry={loadGraph} />;

  const eligibleStudentCount = graphData.students.filter((s) => s.eligible_edges > 0).length;

  return (
    <div className="space-y-4">
      {/* Control Toolbar */}
      <Card className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2.5">
            <AlgorithmSelect
              id="lab-algo"
              value={algorithm}
              onChange={(alg) => {
                setStepMode(false);
                setPlaying(false);
                onAlgorithmChange(alg);
              }}
            />
            <button
              type="button"
              disabled={running}
              onClick={handleRunAlgorithm}
              className="inline-flex items-center gap-1.5 rounded-xl bg-indigo-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-sm shadow-indigo-600/25 hover:bg-indigo-500 disabled:opacity-50"
            >
              <Zap className="h-3.5 w-3.5" />
              {running ? "Running..." : "Run Matching"}
            </button>

            <button
              type="button"
              onClick={() => {
                if (stepMode) {
                  setStepMode(false);
                  setPlaying(false);
                } else {
                  void enterStepMode();
                }
              }}
              className={`inline-flex items-center gap-1.5 rounded-xl border px-3.5 py-1.5 text-xs font-semibold transition ${
                stepMode
                  ? "border-cyan-400 bg-cyan-500/15 text-cyan-700 dark:text-cyan-300"
                  : "border-slate-200 bg-white text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
              }`}
            >
              <GitCommitHorizontal className="h-3.5 w-3.5" />
              {stepMode ? "Exit Step-Through Mode" : "Step Through Augmenting Paths (FF)"}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            {stepMode && (
              <label className="flex items-center gap-1.5 font-medium text-cyan-600 dark:text-cyan-300">
                <input
                  type="checkbox"
                  checked={focusActivePath}
                  onChange={(e) => setFocusActivePath(e.target.checked)}
                  className="rounded border-slate-400 text-cyan-500"
                />
                Focus active path
              </label>
            )}
            <label className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={showAllStudents}
                onChange={(e) => setShowAllStudents(e.target.checked)}
                className="rounded border-slate-400 text-indigo-600"
              />
              All {eligibleStudentCount} eligible students
            </label>
            <label className="flex items-center gap-1.5 text-slate-600 dark:text-slate-300">
              <input
                type="checkbox"
                checked={showTerminals}
                onChange={(e) => setShowTerminals(e.target.checked)}
                className="rounded border-slate-400 text-indigo-600"
              />
              Show S / T nodes
            </label>
          </div>
        </div>

        {/* Live Metrics Strip */}
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-200 pt-3 dark:border-slate-800">
          <Badge tone="emerald">
            Flow / Matched: {activeStep ? activeStep.flow : graphData.run?.matched ?? 0}
            {traceData && stepMode ? ` / ${traceData.max_flow}` : ""}
          </Badge>
          <Badge tone="indigo">Edges: {graphData.edges.length}</Badge>
          <Badge tone="cyan">Openings: {graphData.openings.length}</Badge>
          {graphData.run && !stepMode && (
            <>
              <Badge tone="slate">Avg Rank: {graphData.run.avg_rank?.toFixed(2) ?? "—"}</Badge>
              <Badge tone="slate">#1 Choices: {graphData.run.top_choice}</Badge>
              <Badge tone={graphData.run.blocking_pairs === 0 ? "emerald" : "amber"}>
                Blocking Pairs: {graphData.run.blocking_pairs}
              </Badge>
              <Badge tone="slate">Runtime: {graphData.run.runtime_ms.toFixed(3)} ms</Badge>
            </>
          )}
          <div className="ml-auto flex flex-wrap items-center gap-3 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-4 rounded bg-emerald-500" /> Matched
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-4 rounded bg-cyan-400" /> Forward Path
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-4 rounded bg-amber-400" /> Backward Reroute
            </span>
          </div>
        </div>
      </Card>

      {/* Step-Through Augmenting Path Scrubber Bar */}
      {stepMode && traceData && activeStep && (
        <Card className="border-cyan-500/40 bg-gradient-to-r from-cyan-500/5 via-transparent to-amber-500/5 p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                aria-label="Reset to step 0"
                onClick={() => {
                  setPlaying(false);
                  setStepIdx(0);
                }}
                className="rounded-lg border border-slate-200 p-1.5 hover:bg-slate-100 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                <RotateCcw className="h-4 w-4" />
              </button>
              <button
                type="button"
                aria-label="Previous augmenting path"
                disabled={stepIdx <= 0}
                onClick={() => {
                  setPlaying(false);
                  setStepIdx((s) => Math.max(0, s - 1));
                }}
                className="rounded-lg border border-slate-200 p-1.5 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                <SkipBack className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  if (stepIdx >= traceData.total_steps) setStepIdx(0);
                  setPlaying((p) => !p);
                }}
                className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500"
              >
                {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                {playing ? "Pause" : "Animate"}
              </button>
              <button
                type="button"
                aria-label="Next augmenting path"
                disabled={stepIdx >= traceData.total_steps}
                onClick={() => {
                  setPlaying(false);
                  setStepIdx((s) => Math.min(traceData.total_steps, s + 1));
                }}
                className="rounded-lg border border-slate-200 p-1.5 hover:bg-slate-100 disabled:opacity-40 dark:border-slate-700 dark:hover:bg-slate-800"
              >
                <SkipForward className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={jumpToNextReroute}
                className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-700 hover:bg-amber-500/20 dark:text-amber-300"
              >
                <FastForward className="h-3.5 w-3.5" />
                Jump to Re-routing Step ({traceData.reroute_steps})
              </button>
            </div>

            <div className="flex items-center gap-3">
              <label htmlFor="ff-speed" className="text-xs text-slate-500 dark:text-slate-400">
                Speed:
              </label>
              <select
                id="ff-speed"
                value={speedMs}
                onChange={(e) => setSpeedMs(Number(e.target.value))}
                className="rounded-lg border border-slate-200 bg-white px-2 py-1 text-xs dark:border-slate-700 dark:bg-slate-900"
              >
                <option value={1400}>Slow (1.4s)</option>
                <option value={900}>Normal (0.9s)</option>
                <option value={350}>Fast (0.35s)</option>
              </select>
              <span className="font-mono text-xs font-bold tabular-nums text-cyan-600 dark:text-cyan-400">
                Step {stepIdx} / {traceData.total_steps}
              </span>
            </div>
          </div>

          <div className="mt-3 flex items-center gap-3">
            <input
              type="range"
              aria-label="Augmenting path step slider"
              min={0}
              max={traceData.total_steps}
              value={stepIdx}
              onChange={(e) => {
                setPlaying(false);
                setStepIdx(Number(e.target.value));
              }}
              className="w-full accent-cyan-500"
            />
            <div className="w-28 shrink-0 text-right font-mono text-xs font-bold tabular-nums">
              Flow: {activeStep.flow}/{traceData.max_flow}
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white/80 px-3.5 py-2.5 dark:border-slate-800 dark:bg-slate-950/70">
            <div className="flex items-center gap-2 text-xs font-medium text-slate-800 dark:text-slate-200">
              <Sparkles className="h-4 w-4 shrink-0 text-cyan-500" />
              <span>{activeStep.description}</span>
            </div>
            {activeStep.path_nodes.length > 0 && (
              <div className="flex flex-wrap items-center gap-1 font-mono text-[11px]">
                {activeStep.path_nodes.map((pn, i) => {
                  const label =
                    pn.kind === "source"
                      ? "S"
                      : pn.kind === "sink"
                        ? "T"
                        : pn.kind === "student"
                          ? traceData.student_labels[String(pn.id)]?.roll_no ?? `#${pn.id}`
                          : traceData.opening_labels[String(pn.id)]?.org_name ?? `#${pn.id}`;
                  const edge = activeStep.path_edges[i];
                  return (
                    <span key={`${pn.kind}-${pn.id}-${i}`} className="inline-flex items-center gap-1">
                      <span
                        className={`rounded px-1.5 py-0.5 font-semibold ${
                          pn.kind === "source"
                            ? "bg-cyan-500/20 text-cyan-400"
                            : pn.kind === "sink"
                              ? "bg-emerald-500/20 text-emerald-400"
                              : pn.kind === "student"
                                ? "bg-slate-200 text-slate-800 dark:bg-slate-800 dark:text-slate-200"
                                : "bg-indigo-500/20 text-indigo-600 dark:text-indigo-300"
                        }`}
                      >
                        {label}
                      </span>
                      {edge && (
                        <span className={edge.is_backward ? "text-amber-400 font-bold" : "text-cyan-400"}>
                          {edge.is_backward ? "──(rev)▶" : "──▶"}
                        </span>
                      )}
                    </span>
                  );
                })}
              </div>
            )}
          </div>
        </Card>
      )}

      {/* React Flow Interactive Bipartite Canvas */}
      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-200 px-4 py-2 text-xs text-slate-500 dark:border-slate-800 dark:text-slate-400">
          <span>
            Click any student or opening node to spotlight its edges. Drag to pan, scroll to zoom.
          </span>
          {selectedNode && (
            <button
              type="button"
              onClick={() => setSelectedNode(null)}
              className="font-semibold text-indigo-500 hover:underline"
            >
              Clear spotlight
            </button>
          )}
        </div>
        <div className="h-[640px] w-full bg-slate-50 dark:bg-[#070b13]">
          <ReactFlowProvider>
            <AutoFitController
              triggerKey={`${category}-${algorithm}-${stepMode}-${stepIdx}-${focusActivePath}-${showAllStudents}`}
            />
            <ReactFlow
              nodes={flowNodes}
              edges={flowEdges}
              nodeTypes={NODE_TYPES}
              edgeTypes={EDGE_TYPES}
              fitView
              minZoom={0.25}
              maxZoom={1.8}
              onNodeClick={(_evt, node) => {
                if (node.id.startsWith("student-")) {
                  const id = Number(node.id.replace("student-", ""));
                  setSelectedNode((prev) =>
                    prev?.kind === "student" && prev.id === id ? null : { kind: "student", id }
                  );
                } else if (node.id.startsWith("opening-")) {
                  const id = Number(node.id.replace("opening-", ""));
                  setSelectedNode((prev) =>
                    prev?.kind === "opening" && prev.id === id ? null : { kind: "opening", id }
                  );
                }
              }}
              onPaneClick={() => setSelectedNode(null)}
            >
              <Background gap={22} size={1} color="#334155" />
              <Controls className="!rounded-xl !border-slate-700 !bg-slate-900 !text-slate-200" />
              <MiniMap
                nodeColor={(n) =>
                  n.type === "terminal"
                    ? "#06b6d4"
                    : n.type === "opening"
                      ? "#6366f1"
                      : "#10b981"
                }
                className="!rounded-xl !border !border-slate-700 !bg-slate-900/90"
              />
            </ReactFlow>
          </ReactFlowProvider>
        </div>
      </Card>
    </div>
  );
}

function AutoFitController({ triggerKey }: { triggerKey: string }) {
  const { fitView } = useReactFlow();
  useEffect(() => {
    const id = window.setTimeout(() => {
      void fitView({ padding: 0.16, duration: 240, maxZoom: 1.1 });
    }, 40);
    return () => window.clearTimeout(id);
  }, [triggerKey, fitView]);
  return null;
}
