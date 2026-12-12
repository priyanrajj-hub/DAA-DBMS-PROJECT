import React, { useEffect, useState } from "react";
import { Building2, Check, Database, RefreshCw, X } from "lucide-react";
import { api } from "../api/client";
import { useToast } from "./Toast";
import { Badge } from "./UiPrimitives";
import type { InstitutionConfig, InstitutionResponse } from "../types/api";

export function CollegeModal({
  open,
  data,
  onClose,
  onUpdated,
  onOpenDataStudio,
}: {
  open: boolean;
  data: InstitutionResponse | null;
  onClose: () => void;
  onUpdated: (next: InstitutionResponse, datasetReloaded?: boolean) => void;
  onOpenDataStudio: () => void;
}) {
  const { pushToast } = useToast();
  const [form, setForm] = useState<Omit<InstitutionConfig, "institution_id" | "updated_at">>({
    college_name: "Campus Career & Placement Cell",
    college_short: "AllocIQ Campus",
    coordinator_name: "Training & Placement Officer",
    coordinator_email: "placement@college.edu",
    academic_cycle: "2026–27 Placement Cycle",
    gpa_scale: 10.0,
    one_offer_policy: "PER_CATEGORY",
  });
  const [saving, setSaving] = useState(false);
  const [switchingId, setSwitchingId] = useState<string | null>(null);

  useEffect(() => {
    if (data?.institution) {
      setForm({
        college_name: data.institution.college_name,
        college_short: data.institution.college_short,
        coordinator_name: data.institution.coordinator_name,
        coordinator_email: data.institution.coordinator_email,
        academic_cycle: data.institution.academic_cycle,
        gpa_scale: data.institution.gpa_scale,
        one_offer_policy: data.institution.one_offer_policy,
      });
    }
  }, [data, open]);

  if (!open) return null;

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const updated = await api.updateInstitution(form);
      onUpdated(updated, false);
      pushToast("success", "College Workspace Updated", `${updated.institution.college_name} saved.`);
      onClose();
    } catch (err) {
      pushToast("error", "Save Failed", err instanceof Error ? err.message : "Could not save college profile");
    } finally {
      setSaving(false);
    }
  };

  const handleApplyPreset = async (presetId: "engineering_campus" | "autonomous_tech" | "global_coop") => {
    setSwitchingId(presetId);
    try {
      const updated = await api.applyCollegePreset({ preset_id: presetId });
      onUpdated(updated, true);
      pushToast(
        "success",
        "Campus Profile Switched",
        `${updated.institution.college_name} (${updated.stats.students} students) loaded & solved.`
      );
      onClose();
    } catch (err) {
      pushToast("error", "Preset Switch Failed", err instanceof Error ? err.message : "Failed to apply preset");
    } finally {
      setSwitchingId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="College and drive configuration"
    >
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-zinc-200 bg-white shadow-2xl dark:border-zinc-800 dark:bg-[#111113]">
        <div className="flex items-center justify-between border-b border-zinc-200 px-6 py-4 dark:border-zinc-800">
          <div className="flex items-center gap-2.5">
            <div className="rounded-lg border border-zinc-200 bg-zinc-50 p-2 dark:border-zinc-700 dark:bg-zinc-900">
              <Building2 className="h-4 w-4 text-zinc-700 dark:text-zinc-200" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                College &amp; Placement Cell Settings
              </h2>
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Customize institution identity for official reports or switch between campus cohorts
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close college settings"
            className="rounded-lg p-1.5 text-zinc-500 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-6 p-6">
          <form onSubmit={handleSave} className="space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                Active Institution Profile
              </h3>
              {data && (
                <Badge tone="slate">
                  {data.stats.students} students · {data.stats.branches.length} branches ·{" "}
                  {data.stats.openings} openings
                </Badge>
              )}
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <label className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-300">
                  College / University Name
                </label>
                <input
                  type="text"
                  required
                  value={form.college_name}
                  onChange={(e) => setForm({ ...form, college_name: e.target.value })}
                  placeholder="e.g., PSG College of Technology · Placement Cell"
                  className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs text-zinc-900 focus:border-zinc-400 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-300">
                  Short Label / Header Pill
                </label>
                <input
                  type="text"
                  required
                  value={form.college_short}
                  onChange={(e) => setForm({ ...form, college_short: e.target.value })}
                  placeholder="e.g., PSG Tech"
                  className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs text-zinc-900 focus:border-zinc-400 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-300">
                  Academic Drive / Cycle
                </label>
                <input
                  type="text"
                  required
                  value={form.academic_cycle}
                  onChange={(e) => setForm({ ...form, academic_cycle: e.target.value })}
                  placeholder="e.g., 2026–27 Placement Cycle"
                  className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs text-zinc-900 focus:border-zinc-400 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-300">
                  Coordinator / Placement Officer Name
                </label>
                <input
                  type="text"
                  required
                  value={form.coordinator_name}
                  onChange={(e) => setForm({ ...form, coordinator_name: e.target.value })}
                  placeholder="e.g., Dr. R. Subramanian (TPO)"
                  className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs text-zinc-900 focus:border-zinc-400 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                />
              </div>

              <div>
                <label className="mb-1 block text-[11px] font-medium text-zinc-600 dark:text-zinc-300">
                  Official Coordinator Email
                </label>
                <input
                  type="email"
                  required
                  value={form.coordinator_email}
                  onChange={(e) => setForm({ ...form, coordinator_email: e.target.value })}
                  className="w-full rounded-lg border border-zinc-200 bg-white px-3 py-2 text-xs text-zinc-900 focus:border-zinc-400 focus:outline-none dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenDataStudio();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-50 px-3 py-2 text-xs font-medium text-zinc-700 hover:bg-zinc-100 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200"
              >
                <Database className="h-3.5 w-3.5" />
                Upload Own College CSV / JSON →
              </button>
              <button
                type="submit"
                disabled={saving}
                className="inline-flex items-center gap-1.5 rounded-lg bg-zinc-900 px-4 py-2 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:bg-zinc-100 dark:text-zinc-900"
              >
                <Check className="h-3.5 w-3.5" />
                {saving ? "Saving..." : "Save College Details"}
              </button>
            </div>
          </form>

          {data?.presets && (
            <div className="border-t border-zinc-200 pt-5 dark:border-zinc-800">
              <h3 className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                Or Switch Campus Sandbox Profile (1-Click Cohort Switch)
              </h3>
              <div className="mt-3 grid gap-2.5 sm:grid-cols-3">
                {data.presets.map((p) => {
                  const busy = switchingId === p.id;
                  const active = data.institution.college_name === p.college_name;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      disabled={Boolean(switchingId)}
                      onClick={() => void handleApplyPreset(p.id)}
                      className={`rounded-xl border p-3 text-left transition ${
                        active
                          ? "border-zinc-900 bg-zinc-50 dark:border-zinc-200 dark:bg-zinc-900"
                          : "border-zinc-200 hover:border-zinc-400 hover:bg-zinc-50 dark:border-zinc-800 dark:hover:bg-zinc-900/60"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-semibold text-zinc-950 dark:text-zinc-100">
                          {p.college_short}
                        </span>
                        {busy && <RefreshCw className="h-3 w-3 animate-spin text-zinc-500" />}
                      </div>
                      <div className="mt-1 text-[11px] leading-snug text-zinc-500 dark:text-zinc-400">
                        {p.description}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
