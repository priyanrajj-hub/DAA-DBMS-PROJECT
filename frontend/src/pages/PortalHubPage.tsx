import { ArrowRight, BarChart3, CheckCircle2, GitBranch, LayoutDashboard, Lock, LogIn, ShieldCheck } from "lucide-react";
import { useAuth } from "../contexts/AuthContext";
import { PORTALS, PORTAL_ORDER, canAccessPortal, getDefaultPortalForRole, type PortalId } from "../lib/portals";
import type { PageId } from "../components/Layout";
import { Badge, Card } from "../components/UiPrimitives";
import { AuthPanel } from "./AuthPanel";

export function PortalHubPage({
  onSelectPortal,
  onOpenPublicPage,
  collegeName,
  academicCycle,
}: {
  onSelectPortal: (portalId: PortalId) => void;
  onOpenPublicPage: (page: PageId) => void;
  collegeName?: string;
  academicCycle?: string;
}) {
  const { session, profile, supabaseReady } = useAuth();
  const signedIn = Boolean(session);
  const myPortal = signedIn ? getDefaultPortalForRole(profile?.role) : null;

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-zinc-200 bg-white p-5 shadow-2xs dark:border-zinc-800 dark:bg-zinc-950 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5">
            <div className="inline-flex items-center gap-2 rounded-full border border-zinc-200 bg-zinc-50 px-3 py-1 text-[11px] font-medium text-zinc-600 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-300">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Role-Isolated Campus Placement Platform · {academicCycle || "2026–27"}</span>
            </div>
            <h2 className="text-xl font-bold tracking-tight text-zinc-950 dark:text-zinc-50 sm:text-2xl">
              {collegeName || "AllocIQ"} — Select Your Portal
            </h2>
            <p className="max-w-2xl text-xs text-zinc-500 dark:text-zinc-400 sm:text-sm">
              Each stakeholder operates in a dedicated workspace backed by PostgreSQL Row Level Security and server-verified JWT roles.
              Students, faculty, recruiters, placement officers, and management only see the tools assigned to their role.
            </p>
          </div>
          {signedIn && myPortal && (
            <button
              type="button"
              onClick={() => onSelectPortal(myPortal)}
              className="inline-flex items-center gap-2 rounded-lg bg-zinc-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
            >
              <span>Enter My Portal ({PORTALS[myPortal].shortTitle})</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {PORTAL_ORDER.map((id) => {
          const p = PORTALS[id];
          const Icon = p.icon;
          const unlocked = canAccessPortal(id, profile?.role, signedIn);
          const isPrimary = myPortal === id;
          return (
            <Card
              key={id}
              className={`flex flex-col justify-between p-5 transition ${p.borderHoverClass} ${
                isPrimary ? "ring-2 ring-zinc-900/15 dark:ring-zinc-100/20" : ""
              }`}
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5">
                    <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border ${p.badgeClass}`}>
                      <Icon className="h-4.5 w-4.5" />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                        {p.title}
                      </h3>
                      <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        {p.audience}
                      </p>
                    </div>
                  </div>
                  <div className="shrink-0 whitespace-nowrap">
                    {unlocked ? (
                      <Badge tone={isPrimary ? "emerald" : "slate"}>
                        {signedIn ? (isPrimary ? "Your Portal" : "Unlocked") : "Preview"}
                      </Badge>
                    ) : (
                      <Badge tone="amber">
                        {signedIn ? "Restricted" : "Sign in"}
                      </Badge>
                    )}
                  </div>
                </div>

                <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
                  {p.tagline}
                </p>

                <ul className="space-y-1 text-[11px] text-zinc-600 dark:text-zinc-300">
                  {p.highlights.map((h) => (
                    <li key={h} className="flex items-center gap-1.5">
                      <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      <span>{h}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-4 flex items-center justify-between border-t border-zinc-100 pt-3 dark:border-zinc-800">
                <span className="font-mono text-[10px] text-zinc-500 dark:text-zinc-400">
                  #portal/{p.id}
                </span>
                <button
                  type="button"
                  onClick={() => onSelectPortal(id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition ${
                    unlocked
                      ? "bg-zinc-900 text-white hover:bg-zinc-800 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
                      : "border border-zinc-300 bg-white text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
                  }`}
                >
                  {unlocked ? (
                    <>
                      <span>Open {p.shortTitle}</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </>
                  ) : signedIn ? (
                    <>
                      <Lock className="h-3.5 w-3.5" />
                      <span>View Access Rules</span>
                    </>
                  ) : (
                    <>
                      <LogIn className="h-3.5 w-3.5" />
                      <span>Sign in to Enter</span>
                    </>
                  )}
                </button>
              </div>
            </Card>
          );
        })}
      </div>

      {supabaseReady && <AuthPanel />}

      <Card className="p-4 sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
              Public DAA + DBMS Matching Engine Demo
            </h3>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              Explore the read-only campus allocation dataset, bipartite graph stepper, and algorithm benchmarks without signing in.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => onOpenPublicPage("dashboard")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <LayoutDashboard className="h-3.5 w-3.5" />
              Dashboard
            </button>
            <button
              type="button"
              onClick={() => onOpenPublicPage("matching-lab")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <GitBranch className="h-3.5 w-3.5" />
              Matching Lab
            </button>
            <button
              type="button"
              onClick={() => onOpenPublicPage("compare")}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-800 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <BarChart3 className="h-3.5 w-3.5" />
              Compare
            </button>
          </div>
        </div>
      </Card>
    </div>
  );
}
