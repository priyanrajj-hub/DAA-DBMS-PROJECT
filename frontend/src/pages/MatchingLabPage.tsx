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
} from "lucide-react";
import { api } from "../api/client";
import { CompanyLogo } from "../components/CompanyLogo";
import { StudentAvatar } from "../components/StudentAvatar";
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

/* ---------- Custom React Flow Nodes & Clean Schematic Residual Edges ---------- */

interface TerminalData extends Record<string, unknown> {
  label: string;
  sublabel: string;
  kind: "source" | "sink";
}

function TerminalNode({ data }: NodeProps<FlowNode<TerminalData>>) {
  const isSource = data.kind === "source";
  return (
    <div
      className={`flex h-20 w-20 flex-col items-center justify-center rounded-xl border-2 bg-white shadow-xs dark:bg-zinc-900 ${
        isSource
          ? "border-sky-600 text-sky-900 dark:border-sky-400 dark:text-sky-100"
          : "border-emerald-600 text-emerald-900 dark:border-emerald-400 dark:text-emerald-100"
      }`}
    >
      <Handle type="target" position={Position.Left} id="l-in" className="!bg-zinc-500 !w-2 !h-2" />
      <Handle type="source" position={Position.Right} id="r-out" className="!bg-zinc-500 !w-2 !h-2" />
      <span className="text-base font-bold tracking-tight">{data.label}</span>
      <span className="text-[10px] font-mono text-zinc-500 dark:text-zinc-400">{data.sublabel}</span>
    </div>
  );
}

interface StudentNodeData extends Record<string, unknown> {
  studentId: number;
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
  let border = "border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900";
  if (data.rerouted) {
    border = "border-amber-500 bg-amber-50 dark:bg-amber-950/60 ring-2 ring-amber-400/40";
  } else if (data.newlyPlaced || data.onActivePath) {
    border = "border-sky-600 bg-sky-50 dark:bg-sky-950/60 ring-2 ring-sky-500/30";
  } else if (data.matched) {
    border = "border-emerald-500/70 bg-emerald-50/50 dark:bg-emerald-950/30";
  }
  if (data.selected) {
    border += " ring-2 ring-zinc-900 dark:ring-zinc-100";
  }

  return (
    <div
      className={`relative w-56 rounded-xl border px-3 py-2 text-left shadow-2xs transition-all duration-200 ${border} ${
        data.dimmed ? "opacity-25" : "opacity-100"
      }`}
    >
      <Handle type="target" position={Position.Left} id="l-in" className="!bg-zinc-400 !w-1.5 !h-1.5" />
      <Handle type="source" position={Position.Right} id="r-out" className="!bg-zinc-500 !w-2 !h-2" />
      <Handle type="target" position={Position.Right} id="r-in" className="!bg-amber-500 !w-1.5 !h-1.5" />
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <StudentAvatar name={data.name} studentId={data.studentId} size="xs" />
          <span className="truncate text-xs font-semibold text-zinc-950 dark:text-zinc-100">
            {data.name}
          </span>
        </div>
        {data.rerouted ? (
          <span className="rounded bg-amber-500 px-1.5 py-0.5 text-[9px] font-bold text-white">
            REROUTED
          </span>
        ) : data.newlyPlaced ? (
          <span className="rounded bg-sky-600 px-1.5 py-0.5 text-[9px] font-bold text-white">
            +1 SEAT
          </span>
        ) : null}
      </div>
      <div className="mt-1 flex items-center justify-between text-[10px] text-zinc-500 dark:text-zinc-400">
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
  let border = "border-zinc-200 dark:border-zinc-700 bg-white dark:bg-zinc-900";
  if (data.onActivePath) {
    border = "border-sky-600 bg-sky-50 dark:bg-sky-950/60 ring-2 ring-sky-500/30";
  } else if (data.filled >= data.capacity) {
    border = "border-emerald-500/70 bg-emerald-50/40 dark:bg-emerald-950/25";
  }
  if (data.selected) {
    border += " ring-2 ring-zinc-900 dark:ring-zinc-100";
  }

  return (
    <div
      className={`relative w-64 rounded-xl border px-3 py-2.5 text-left shadow-2xs transition-all duration-200 ${border} ${
        data.dimmed ? "opacity-25" : "opacity-100"
      }`}
    >
      <Handle type="target" position={Position.Left} id="l-in" className="!bg-emerald-600 !w-2 !h-2" />
      <Handle type="source" position={Position.Left} id="l-out" className="!bg-amber-500 !w-1.5 !h-1.5" />
      <Handle type="source" position={Position.Right} id="r-out" className="!bg-emerald-600 !w-2 !h-2" />
      <div className="flex items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <CompanyLogo
            orgName={data.orgName}
            logoUrl={data.logoUrl}
            brandColor={data.brandColor}
            kind={data.kind}
            size="sm"
          />
          <span className="truncate text-xs font-semibold text-zinc-950 dark:text-zinc-100">
            {data.orgName}
          </span>
        </div>
        <span className="shrink-0 font-mono text-[11px] font-semibold tabular-nums text-emerald-700 dark:text-emerald-400">
          {data.filled}/{data.capacity}
        </span>
      </div>
      <div className="mt-1.5 flex items-center justify-between gap-2">
        <SeatDots filled={data.filled} capacity={data.capacity} highlight={data.onActivePath} />
        <span className="text-[10px] font-mono text-zinc-500 dark:text-zinc-400">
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
    curvature: edgeKind === "path-backward" ? 0.36 : 0.25,
  });

  const stroke =
    edgeKind === "path-backward"
      ? "#d97706"
      : edgeKind === "path-forward"
        ? "#0284c7"
        : edgeKind === "matched"
          ? "#059669"
          : "#a1a1aa";

  const strokeWidth =
    edgeKind === "path-backward" || edgeKind === "path-forward"
      ? 2.8
      : edgeKind === "matched"
        ? 2.0
        : 1;

  const opacity = data?.dimmed
    ? 0.08
    : edgeKind === "candidate"
      ? 0.22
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
        style={{ stroke, strokeWidth, opacity }}
        className={animClass}
      />
      {data?.label && (edgeKind === "path-forward" || edgeKind === "path-backward") && (
        <EdgeLabelRenderer>
          <div
            style={{
              transform: `translate(-50%, -50%) translate(${labelX}px,${labelY}px)`,
            }}
            className={`nodrag nopan pointer-events-none absolute rounded-md border px-1.5 py-0.5 font-mono text-[10px] font-semibold shadow-xs ${
              edgeKind === "path-backward"
                ? "border-amber-300 bg-amber-50 text-amber-900 dark:border-amber-600 dark:bg-amber-950 dark:text-amber-200"
                : "border-sky-300 bg-sky-50 text-sky-900 dark:border-sky-600 dark:bg-sky-950 dark:text-sky-200"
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

  const [stepMode, setStepMode] = useState(false);
  const [stepIdx, setStepIdx] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speedMs, setSpeedMs] = useState(900);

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
        pushToast("info", "No backward re-routing steps", "This category achieved max flow without backward residual edges.");
      }
    }
  };

  const activeStep = stepMode && traceData ? traceData.steps[stepIdx] ?? traceData.steps[0] : null;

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

    const eligibleStudents = graphData.students.filter(
      (s) => s.eligible_edges > 0 || activeAssign[s.student_id] !== undefined
    );
    const isFocusedPathView = Boolean(
      stepMode && focusActivePath && !showAllStudents && activeStep && activeStep.path_nodes.length > 0
    );

    let visibleOpenings = graphData.openings;
    let visibleStudents = eligibleStudents;

    if (isFocusedPathView) {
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
        width: 112,
        height: 64,
        position: { x: 10, y: midY - 40 },
        data: { label: "S", sublabel: "Source (cap=1)", kind: "source" } satisfies TerminalData,
      });
      nodes.push({
        id: "T",
        type: "terminal",
        width: 112,
        height: 64,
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
        width: 224,
        height: 56,
        position: { x: 190, y: idx * studentGap },
        data: {
          studentId: st.student_id,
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
        width: 256,
        height: 64,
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
          data: { kind: "path-backward", label: revActive.label, dimmed: false } satisfies BipartiteEdgeData,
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
              className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
            >
              <Play className="h-3.5 w-3.5" />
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
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-1.5 text-xs font-medium transition ${
                stepMode
                  ? "border-sky-600 bg-sky-50 text-sky-900 dark:border-sky-500 dark:bg-sky-950/60 dark:text-sky-200"
                  : "border-zinc-200 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
              }`}
            >
              <GitCommitHorizontal className="h-3.5 w-3.5" />
              {stepMode ? "Exit Step-Through Mode" : "Step Through Augmenting Paths (FF)"}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-xs">
            {stepMode && (
              <label className="flex items-center gap-1.5 font-medium text-sky-700 dark:text-sky-300">
                <input
                  type="checkbox"
                  checked={focusActivePath}
                  onChange={(e) => setFocusActivePath(e.target.checked)}
                  className="rounded border-zinc-400"
                />
                Focus active path
              </label>
            )}
            <label className="flex items-center gap-1.5 text-zinc-600 dark:text-zinc-300">
              <input
                type="checkbox"
                checked={showAllStudents}
                onChange={(e) => setShowAllStudents(e.target.checked)}
                className="rounded border-zinc-400"
              />
              All {eligibleStudentCount} eligible students
            </label>
            <label className="flex items-center gap-1.5 text-zinc-600 dark:text-zinc-300">
              <input
                type="checkbox"
                checked={showTerminals}
                onChange={(e) => setShowTerminals(e.target.checked)}
                className="rounded border-zinc-400"
              />
              Show S / T nodes
            </label>
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-zinc-200 pt-3 dark:border-zinc-800">
          <Badge tone="emerald">
            Flow / Matched: {activeStep ? activeStep.flow : graphData.run?.matched ?? 0}
            {traceData && stepMode ? ` / ${traceData.max_flow}` : ""}
          </Badge>
          <Badge tone="slate">Edges: {graphData.edges.length}</Badge>
          <Badge tone="slate">Openings: {graphData.openings.length}</Badge>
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
          <div className="ml-auto flex flex-wrap items-center gap-3 text-[11px] text-zinc-500 dark:text-zinc-400">
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-4 rounded-xs bg-emerald-600" /> Matched
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-4 rounded-xs bg-sky-600" /> Forward Path
            </span>
            <span className="inline-flex items-center gap-1">
              <span className="h-2 w-4 rounded-xs bg-amber-500" /> Backward Reroute
            </span>
          </div>
        </div>
      </Card>

      {stepMode && traceData && activeStep && (
        <Card className="border-sky-200 bg-sky-50/40 p-4 dark:border-sky-900/70 dark:bg-sky-950/20">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                aria-label="Reset to step 0"
                onClick={() => {
                  setPlaying(false);
                  setStepIdx(0);
                }}
                className="rounded-lg border border-zinc-200 bg-white p-1.5 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:hover:bg-zinc-800"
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
                className="rounded-lg border border-zinc-200 bg-white p-1.5 hover:bg-zinc-50 disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-900"
              >
                <SkipBack className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  if (stepIdx >= traceData.total_steps) setStepIdx(0);
                  setPlaying((p) => !p);
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-3.5 py-1.5 text-xs font-medium text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900"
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
                className="rounded-lg border border-zinc-200 bg-white p-1.5 hover:bg-zinc-50 disabled:opacity-40 dark:border-zinc-700 dark:bg-zinc-900"
              >
                <SkipForward className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={jumpToNextReroute}
                className="inline-flex items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-medium text-amber-900 hover:bg-amber-100 dark:border-amber-700 dark:bg-amber-950/60 dark:text-amber-200"
              >
                <FastForward className="h-3.5 w-3.5" />
                Jump to Re-routing Step ({traceData.reroute_steps})
              </button>
            </div>

            <div className="flex items-center gap-3">
              <label htmlFor="ff-speed" className="text-xs text-zinc-500 dark:text-zinc-400">
                Speed:
              </label>
              <select
                id="ff-speed"
                value={speedMs}
                onChange={(e) => setSpeedMs(Number(e.target.value))}
                className="rounded-lg border border-zinc-200 bg-white px-2 py-1 text-xs dark:border-zinc-700 dark:bg-zinc-900"
              >
                <option value={1400}>Slow (1.4s)</option>
                <option value={900}>Normal (0.9s)</option>
                <option value={350}>Fast (0.35s)</option>
              </select>
              <span className="font-mono text-xs font-semibold tabular-nums text-zinc-800 dark:text-zinc-200">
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
              className="w-full accent-zinc-900 dark:accent-zinc-100"
            />
            <div className="w-28 shrink-0 text-right font-mono text-xs font-semibold tabular-nums">
              Flow: {activeStep.flow}/{traceData.max_flow}
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-200 bg-white px-3.5 py-2.5 dark:border-zinc-800 dark:bg-zinc-900">
            <div className="text-xs font-medium text-zinc-800 dark:text-zinc-200">
              {activeStep.description}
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
                            ? "bg-sky-100 text-sky-900 dark:bg-sky-950 dark:text-sky-200"
                            : pn.kind === "sink"
                              ? "bg-emerald-100 text-emerald-900 dark:bg-emerald-950 dark:text-emerald-200"
                              : pn.kind === "student"
                                ? "bg-zinc-100 text-zinc-800 dark:bg-zinc-800 dark:text-zinc-200"
                                : "bg-zinc-900 text-white dark:bg-zinc-200 dark:text-zinc-900"
                        }`}
                      >
                        {label}
                      </span>
                      {edge && (
                        <span className={edge.is_backward ? "font-bold text-amber-600" : "text-sky-600"}>
                          {edge.is_backward ? "--(rev)->" : "-->"}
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

      <Card className="overflow-hidden">
        <div className="flex items-center justify-between border-b border-zinc-200 px-4 py-2 text-xs text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
          <span>
            Click any student or opening node to spotlight its edges. Drag to pan, scroll to zoom.
          </span>
          {selectedNode && (
            <button
              type="button"
              onClick={() => setSelectedNode(null)}
              className="font-semibold text-zinc-900 underline dark:text-zinc-100"
            >
              Clear spotlight
            </button>
          )}
        </div>
        <div className="h-[640px] w-full bg-[#fafafa] dark:bg-[#09090b]">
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
              <Background gap={20} size={1} color="#a1a1aa" />
              <Controls className="!rounded-lg !border-zinc-200 !bg-white !text-zinc-800 dark:!border-zinc-700 dark:!bg-zinc-900 dark:!text-zinc-200" />
              <MiniMap
                nodeColor={(n) =>
                  n.type === "terminal"
                    ? "#0284c7"
                    : n.type === "opening"
                      ? "#18181b"
                      : "#059669"
                }
                className="!rounded-lg !border !border-zinc-200 !bg-white dark:!border-zinc-700 dark:!bg-zinc-900"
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
