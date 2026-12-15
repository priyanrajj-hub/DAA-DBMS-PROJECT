import { useCallback, useEffect, useState } from "react";
import { Flag, RefreshCw, ShieldAlert, ShieldCheck } from "lucide-react";
import { api } from "../api/client";
import { useAuth, type HrStatus, type UserRole } from "../contexts/AuthContext";
import { useToast } from "../components/Toast";
import { Badge, Card, EmptyState, ErrorState, LoadingState } from "../components/UiPrimitives";

interface AdminUserRow {
  id: string;
  role: UserRole;
  hr_status: HrStatus;
  full_name: string;
  company_name: string;
  headline: string;
  created_at: string;
}

interface CareerAuditRow {
  id: number;
  actor_id: string | null;
  actor_role: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  detail: Record<string, unknown>;
  created_at: string;
}

export function AdminRolesPage() {
  const { profile, supabaseReady } = useAuth();
  const { pushToast } = useToast();
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [logs, setLogs] = useState<CareerAuditRow[]>([]);
  const [reports, setReports] = useState<Awaited<ReturnType<typeof api.adminListReports>>["reports"]>([]);
  const [roleFilter, setRoleFilter] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const loadAll = useCallback(async () => {
    if (!supabaseReady || profile?.role !== "admin") {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const [uRes, lRes, rRes] = await Promise.all([
        api.adminListUsers(roleFilter),
        api.adminGetCareerAuditLog(),
        api.adminListReports().catch(() => ({ reports: [] })),
      ]);
      setUsers(uRes.users);
      setLogs(lRes.logs);
      setReports(rRes.reports);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load admin governance data.");
    } finally {
      setLoading(false);
    }
  }, [profile?.role, roleFilter, supabaseReady]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const updateRole = async (targetId: string, role: UserRole, hrStatus?: HrStatus) => {
    setBusyId(targetId);
    try {
      await api.adminSetUserRole(targetId, role, hrStatus);
      pushToast("success", "Role Updated", `User updated to ${role}${hrStatus ? ` (${hrStatus})` : ""}.`);
      await loadAll();
    } catch (err) {
      pushToast("error", "Role Update Failed", err instanceof Error ? err.message : "Permission denied.");
    } finally {
      setBusyId(null);
    }
  };

  if (!supabaseReady || profile?.role !== "admin") {
    return (
      <Card className="p-6">
        <div className="flex items-start gap-3">
          <ShieldAlert className="h-5 w-5 text-amber-600 dark:text-amber-400" />
          <div>
            <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
              Admin Access Required
            </h2>
            <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
              Only verified administrators can view all accounts, approve HR verification requests, or grant roles.
            </p>
          </div>
        </div>
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      <Card className="p-4 sm:p-5">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-zinc-700 dark:text-zinc-300" />
            <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
              Role & HR Verification Governance
            </h2>
          </div>
          <div className="flex items-center gap-2">
            <select
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
              aria-label="Filter users by role"
              className="rounded-lg border border-zinc-300 bg-white px-2.5 py-1.5 text-xs text-zinc-900 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            >
              <option value="">All roles</option>
              <option value="student">Students</option>
              <option value="professor">Professors</option>
              <option value="trainer">Trainers</option>
              <option value="coordinator">Coordinators</option>
              <option value="hr">Verified HR</option>
              <option value="placement_officer">Placement Officers</option>
              <option value="principal">Principals / Mgmt</option>
              <option value="admin">Admins</option>
            </select>
            <button
              type="button"
              onClick={() => void loadAll()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-2.5 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Refresh
            </button>
          </div>
        </div>

        {loading ? (
          <LoadingState label="Loading user accounts…" />
        ) : error ? (
          <ErrorState message={error} onRetry={() => void loadAll()} />
        ) : users.length === 0 ? (
          <EmptyState title="No matching accounts" description="No profiles matched the current filter." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-zinc-200 text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                  <th className="py-2 pr-3 font-medium">Name / Company</th>
                  <th className="py-2 pr-3 font-medium">User ID</th>
                  <th className="py-2 pr-3 font-medium">Role</th>
                  <th className="py-2 pr-3 font-medium">HR Status</th>
                  <th className="py-2 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/70">
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="py-2.5 pr-3">
                      <div className="font-medium text-zinc-900 dark:text-zinc-100">
                        {u.full_name || "Unnamed User"}
                      </div>
                      <div className="text-[11px] text-zinc-500 dark:text-zinc-400">
                        {u.company_name || u.headline || "—"}
                      </div>
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                      {u.id.slice(0, 8)}…
                    </td>
                    <td className="py-2.5 pr-3">
                      <Badge tone={u.role === "admin" || u.role === "principal" ? "indigo" : u.role === "hr" ? "emerald" : u.role === "placement_officer" ? "amber" : "slate"}>
                        {u.role}
                      </Badge>
                    </td>
                    <td className="py-2.5 pr-3">
                      <Badge tone={u.hr_status === "verified" ? "emerald" : u.hr_status === "pending" ? "amber" : u.hr_status === "rejected" ? "rose" : "slate"}>
                        {u.hr_status}
                      </Badge>
                    </td>
                    <td className="py-2.5 text-right space-x-1.5 whitespace-nowrap">
                      {u.id !== profile?.id ? (
                        <>
                          <select
                            aria-label="Assign portal role"
                            value={u.role}
                            disabled={busyId === u.id}
                            onChange={(e) => {
                              const nextRole = e.target.value as UserRole;
                              const nextStatus: HrStatus = nextRole === "hr" ? "verified" : "none";
                              if (nextRole && nextRole !== u.role) {
                                void updateRole(u.id, nextRole, nextStatus);
                              }
                            }}
                            className="rounded-md border border-zinc-300 bg-white px-2 py-1 text-[11px] dark:border-zinc-700 dark:bg-zinc-950"
                          >
                            <option value="student">Student</option>
                            <option value="professor">Professor</option>
                            <option value="trainer">Trainer</option>
                            <option value="coordinator">Coordinator</option>
                            <option value="hr">Verified HR</option>
                            <option value="placement_officer">Placement Officer</option>
                            <option value="principal">Principal / Mgmt</option>
                            <option value="admin">Admin</option>
                          </select>
                          {u.role === "student" && u.hr_status === "pending" && (
                            <>
                              <button
                                type="button"
                                disabled={busyId === u.id}
                                onClick={() => void updateRole(u.id, "hr", "verified")}
                                className="rounded-md bg-emerald-700 px-2 py-1 text-[11px] font-medium text-white hover:bg-emerald-800 disabled:opacity-50"
                              >
                                Verify HR
                              </button>
                              <button
                                type="button"
                                disabled={busyId === u.id}
                                onClick={() => void updateRole(u.id, "student", "rejected")}
                                className="rounded-md border border-zinc-300 px-2 py-1 text-[11px] font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
                              >
                                Reject
                              </button>
                            </>
                          )}
                        </>
                      ) : (
                        <span className="text-[11px] text-zinc-400">Current admin</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card className="p-4 sm:p-5">
        <div className="mb-3 flex items-center gap-2">
          <Flag className="h-4 w-4 text-rose-600 dark:text-rose-400" />
          <h3 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
            Abuse Reports Moderation
          </h3>
        </div>
        {reports.length === 0 ? (
          <EmptyState title="No abuse reports" description="Reports filed from HR Connect appear here for admin review." />
        ) : (
          <ul className="divide-y divide-zinc-100 text-xs dark:divide-zinc-800/70">
            {reports.map((rep) => (
              <li key={rep.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                <div className="space-y-0.5">
                  <p className="font-medium text-zinc-900 dark:text-zinc-100">{rep.reason}</p>
                  <p className="font-mono text-[10px] text-zinc-500">
                    Reporter {rep.reporter_id.slice(0, 8)} → User {rep.reported_user_id.slice(0, 8)} · {new Date(rep.created_at).toLocaleString()}
                  </p>
                </div>
                <select
                  value={rep.status}
                  aria-label="Update report status"
                  onChange={(e) =>
                    void api.adminUpdateReport(rep.id, e.target.value as "open" | "reviewed" | "resolved")
                      .then(loadAll)
                      .catch((err) => pushToast("error", "Failed", err.message))
                  }
                  className="rounded-md border border-zinc-300 bg-white px-2 py-1 text-[11px] dark:border-zinc-700 dark:bg-zinc-950"
                >
                  <option value="open">Open</option>
                  <option value="reviewed">Reviewed</option>
                  <option value="resolved">Resolved</option>
                </select>
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card className="p-4 sm:p-5">
        <h3 className="mb-3 text-sm font-semibold text-zinc-950 dark:text-zinc-50">
          Career RBAC Audit Log
        </h3>
        {logs.length === 0 ? (
          <EmptyState title="No audit events yet" description="Role changes and HR verification requests appear here." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-zinc-200 text-zinc-500 dark:border-zinc-800 dark:text-zinc-400">
                  <th className="py-2 pr-3 font-medium">Timestamp</th>
                  <th className="py-2 pr-3 font-medium">Actor</th>
                  <th className="py-2 pr-3 font-medium">Action</th>
                  <th className="py-2 font-medium">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-100 dark:divide-zinc-800/70">
                {logs.map((row) => (
                  <tr key={row.id}>
                    <td className="py-2 pr-3 font-mono text-[11px] text-zinc-500 dark:text-zinc-400 whitespace-nowrap">
                      {new Date(row.created_at).toLocaleString()}
                    </td>
                    <td className="py-2 pr-3">{row.actor_role}</td>
                    <td className="py-2 pr-3 font-medium">{row.action}</td>
                    <td className="py-2 font-mono text-[11px] text-zinc-500 dark:text-zinc-400">
                      {JSON.stringify(row.detail)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
