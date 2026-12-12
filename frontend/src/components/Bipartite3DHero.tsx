import { useEffect, useRef, useState } from "react";
import { ArrowRight, Globe2, Orbit, Sparkles } from "lucide-react";
import { CompanyLogo } from "./CompanyLogo";
import type { CategoryKind, DashboardResponse } from "../types/api";

interface Point3D {
  x: number;
  y: number;
  z: number;
  label: string;
  color: string;
  radius: number;
  group: "student" | "core" | "opening";
}

export function Bipartite3DHero({
  data,
  category,
  onOpenLab,
  onOpenDataStudio,
}: {
  data: DashboardResponse;
  category: CategoryKind;
  onOpenLab: () => void;
  onOpenDataStudio: () => void;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rotationRef = useRef({ yaw: 0.35, pitch: 0.16, dragging: false, lastX: 0, lastY: 0 });
  const [hovering, setHovering] = useState(false);

  const topOpenings = data.opening_fill_rates.slice(0, 8);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let animId = 0;
    let t = 0;

    // Build 3D bipartite topology nodes: Left cloud = Branches, Center = Engine, Right cloud = Top Openings
    const nodes: Point3D[] = [];
    const branchCount = Math.max(1, data.branch_placement.length);
    data.branch_placement.forEach((b, i) => {
      const angle = (i / branchCount) * Math.PI * 2;
      nodes.push({
        x: -165 + Math.cos(angle) * 28,
        y: (i - (branchCount - 1) / 2) * 38,
        z: Math.sin(angle) * 68,
        label: `${b.branch} (${b.placed}/${b.students})`,
        color: "#06b6d4",
        radius: 5.5,
        group: "student",
      });
    });

    nodes.push({
      x: 0,
      y: 0,
      z: 0,
      label: "FlowNet",
      color: "#6366f1",
      radius: 11,
      group: "core",
    });

    const openCount = Math.max(1, topOpenings.length);
    topOpenings.forEach((op, i) => {
      const angle = (i / openCount) * Math.PI * 2 + 0.5;
      nodes.push({
        x: 165 + Math.cos(angle) * 28,
        y: (i - (openCount - 1) / 2) * 30,
        z: Math.sin(angle) * 74,
        label: op.org_name,
        color: op.fill_pct >= 100 ? "#10b981" : "#a855f7",
        radius: 6,
        group: "opening",
      });
    });

    const studentNodes = nodes.filter((n) => n.group === "student");
    const coreNode = nodes.find((n) => n.group === "core")!;
    const openingNodes = nodes.filter((n) => n.group === "opening");

    const project = (p: Point3D, yaw: number, pitch: number, w: number, h: number) => {
      const cosY = Math.cos(yaw);
      const sinY = Math.sin(yaw);
      const cosP = Math.cos(pitch);
      const sinP = Math.sin(pitch);

      const x1 = p.x * cosY - p.z * sinY;
      const z1 = p.x * sinY + p.z * cosY;
      const y2 = p.y * cosP - z1 * sinP;
      const z2 = p.y * sinP + z1 * cosP;

      const fov = 460;
      const scale = fov / (fov + z2 + 120);
      return {
        sx: w / 2 + x1 * scale,
        sy: h / 2 + y2 * scale,
        scale,
        z: z2,
      };
    };

    const render = () => {
      const dpr = window.devicePixelRatio || 1;
      const rect = canvas.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) {
        animId = requestAnimationFrame(render);
        return;
      }
      if (canvas.width !== Math.round(rect.width * dpr) || canvas.height !== Math.round(rect.height * dpr)) {
        canvas.width = Math.round(rect.width * dpr);
        canvas.height = Math.round(rect.height * dpr);
      }

      ctx.save();
      ctx.scale(dpr, dpr);
      ctx.clearRect(0, 0, rect.width, rect.height);

      if (!rotationRef.current.dragging) {
        rotationRef.current.yaw += hovering ? 0.0015 : 0.0042;
      }
      t += 0.018;

      const { yaw, pitch } = rotationRef.current;

      // Subtle 3D orbit rings around FlowNet center
      const cProj = project(coreNode, yaw, pitch, rect.width, rect.height);
      ctx.beginPath();
      ctx.ellipse(cProj.sx, cProj.sy, 68 * cProj.scale, 24 * cProj.scale, 0.2, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(99, 102, 241, 0.25)";
      ctx.lineWidth = 1.2;
      ctx.stroke();

      // Draw curved 3D bipartite edges + animated flow packets
      studentNodes.forEach((sn, si) => {
        const sp = project(sn, yaw, pitch, rect.width, rect.height);
        // Student -> FlowNet
        ctx.beginPath();
        ctx.moveTo(sp.sx, sp.sy);
        ctx.quadraticCurveTo((sp.sx + cProj.sx) / 2, sp.sy - 14, cProj.sx, cProj.sy);
        ctx.strokeStyle = "rgba(6, 182, 212, 0.24)";
        ctx.lineWidth = 1.2;
        ctx.stroke();

        // Packet S -> Core
        const p1 = (t * 0.55 + si * 0.23) % 1;
        const qx = (1 - p1) * (1 - p1) * sp.sx + 2 * (1 - p1) * p1 * ((sp.sx + cProj.sx) / 2) + p1 * p1 * cProj.sx;
        const qy = (1 - p1) * (1 - p1) * sp.sy + 2 * (1 - p1) * p1 * (sp.sy - 14) + p1 * p1 * cProj.sy;
        ctx.beginPath();
        ctx.arc(qx, qy, 2.2, 0, Math.PI * 2);
        ctx.fillStyle = "#22d3ee";
        ctx.fill();
      });

      openingNodes.forEach((on, oi) => {
        const op = project(on, yaw, pitch, rect.width, rect.height);
        ctx.beginPath();
        ctx.moveTo(cProj.sx, cProj.sy);
        ctx.quadraticCurveTo((cProj.sx + op.sx) / 2, op.sy + 14, op.sx, op.sy);
        ctx.strokeStyle = "rgba(16, 185, 129, 0.28)";
        ctx.lineWidth = 1.2;
        ctx.stroke();

        const p2 = (t * 0.55 + oi * 0.19 + 0.5) % 1;
        const rx = (1 - p2) * (1 - p2) * cProj.sx + 2 * (1 - p2) * p2 * ((cProj.sx + op.sx) / 2) + p2 * p2 * op.sx;
        const ry = (1 - p2) * (1 - p2) * cProj.sy + 2 * (1 - p2) * p2 * (op.sy + 14) + p2 * p2 * op.sy;
        ctx.beginPath();
        ctx.arc(rx, ry, 2.4, 0, Math.PI * 2);
        ctx.fillStyle = "#34d399";
        ctx.fill();
      });

      // Depth-sorted 3D spheres + crisp labels
      const projected = nodes
        .map((n) => ({ node: n, ...project(n, yaw, pitch, rect.width, rect.height) }))
        .sort((a, b) => b.z - a.z);

      for (const item of projected) {
        const r = item.node.radius * item.scale;
        const grad = ctx.createRadialGradient(item.sx - r * 0.3, item.sy - r * 0.3, r * 0.1, item.sx, item.sy, r * 2.2);
        grad.addColorStop(0, "#ffffff");
        grad.addColorStop(0.35, item.node.color);
        grad.addColorStop(1, "rgba(15, 23, 42, 0)");

        ctx.beginPath();
        ctx.arc(item.sx, item.sy, r * 2.1, 0, Math.PI * 2);
        ctx.fillStyle = grad;
        ctx.fill();

        ctx.beginPath();
        ctx.arc(item.sx, item.sy, r, 0, Math.PI * 2);
        ctx.fillStyle = item.node.color;
        ctx.fill();

        if (item.scale > 0.72) {
          ctx.font = `${item.node.group === "core" ? "700 11px" : "600 10px"} Inter, sans-serif`;
          ctx.fillStyle = "rgba(226, 232, 240, 0.88)";
          ctx.textAlign = "center";
          ctx.fillText(item.node.label, item.sx, item.sy - r - 6);
        }
      }

      ctx.restore();
      animId = requestAnimationFrame(render);
    };

    animId = requestAnimationFrame(render);
    return () => cancelAnimationFrame(animId);
  }, [data.branch_placement, topOpenings, hovering]);

  return (
    <div className="relative overflow-hidden rounded-3xl border border-indigo-500/25 bg-gradient-to-br from-[#0b1224] via-[#0e172e] to-[#08101e] p-6 text-slate-100 shadow-2xl shadow-indigo-950/30">
      {/* Ambient 3D radial aura */}
      <div className="pointer-events-none absolute -left-24 -top-24 h-72 w-72 rounded-full bg-indigo-500/20 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-24 right-12 h-72 w-72 rounded-full bg-cyan-500/15 blur-3xl" />

      <div className="relative z-10 grid items-center gap-6 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-6">
          <div className="inline-flex items-center gap-2 rounded-full border border-cyan-400/30 bg-cyan-400/10 px-3 py-1 text-[11px] font-semibold text-cyan-300">
            <Orbit className="h-3.5 w-3.5 animate-spin" style={{ animationDuration: "8s" }} />
            Interactive 3D Bipartite Flow Topology · {category}
          </div>

          <h2 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
            Optimal Campus Seat Allocation with{" "}
            <span className="bg-gradient-to-r from-cyan-400 via-indigo-400 to-emerald-400 bg-clip-text text-transparent">
              Residual Max-Flow
            </span>
          </h2>

          <p className="max-w-xl text-xs leading-relaxed text-slate-300 sm:text-sm">
            Allocating <strong className="text-white">{data.kpis.total_students}</strong> cleaned students across{" "}
            <strong className="text-white">{data.kpis.total_openings}</strong> real-world companies, internships &
            faculty labs (<strong className="text-emerald-400">{data.kpis.placed_count}</strong> seated in {category} via{" "}
            <span className="font-mono text-cyan-300">{data.algorithm}</span>).
          </p>

          {/* Real Online Company Logos Strip */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {topOpenings.slice(0, 6).map((op) => (
              <div
                key={op.opening_id}
                className="flex items-center gap-1.5 rounded-xl border border-white/10 bg-white/5 px-2.5 py-1 backdrop-blur"
              >
                <CompanyLogo
                  orgName={op.org_name}
                  logoUrl={op.logo_url}
                  brandColor={op.brand_color}
                  kind={op.kind}
                  size="sm"
                />
                <span className="text-[11px] font-semibold text-slate-200">{op.org_name}</span>
              </div>
            ))}
          </div>

          <div className="flex flex-wrap items-center gap-3 pt-2">
            <button
              type="button"
              onClick={onOpenLab}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-cyan-600 px-4 py-2.5 text-xs font-semibold text-white shadow-lg shadow-indigo-600/30 transition hover:brightness-110"
            >
              <Sparkles className="h-4 w-4" />
              Animate Augmenting Paths
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onOpenDataStudio}
              className="inline-flex items-center gap-2 rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-xs font-semibold text-slate-200 backdrop-blur transition hover:bg-white/10"
            >
              <Globe2 className="h-4 w-4 text-cyan-400" />
              Import Online Dataset
            </button>
          </div>
        </div>

        {/* Interactive 3D Canvas */}
        <div className="lg:col-span-6">
          <div
            className="relative h-64 w-full cursor-grab overflow-hidden rounded-2xl border border-white/10 bg-[#070b15]/80 active:cursor-grabbing sm:h-72"
            onMouseEnter={() => setHovering(true)}
            onMouseLeave={() => {
              setHovering(false);
              rotationRef.current.dragging = false;
            }}
            onMouseDown={(e) => {
              rotationRef.current.dragging = true;
              rotationRef.current.lastX = e.clientX;
              rotationRef.current.lastY = e.clientY;
            }}
            onMouseMove={(e) => {
              if (!rotationRef.current.dragging) return;
              const dx = e.clientX - rotationRef.current.lastX;
              const dy = e.clientY - rotationRef.current.lastY;
              rotationRef.current.lastX = e.clientX;
              rotationRef.current.lastY = e.clientY;
              rotationRef.current.yaw += dx * 0.01;
              rotationRef.current.pitch = Math.max(-0.7, Math.min(0.7, rotationRef.current.pitch + dy * 0.008));
            }}
            onMouseUp={() => {
              rotationRef.current.dragging = false;
            }}
          >
            <canvas ref={canvasRef} className="h-full w-full" />
            <div className="pointer-events-none absolute bottom-2.5 right-3 rounded-lg border border-white/10 bg-slate-950/75 px-2.5 py-1 text-[10px] text-slate-400 backdrop-blur">
              Drag to rotate 3D topology
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
