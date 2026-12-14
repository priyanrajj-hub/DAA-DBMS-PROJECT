import React, { useState } from "react";
import { KeyRound, LogOut, Mail, ShieldCheck, UserCheck } from "lucide-react";
import { api } from "../api/client";
import { useAuth } from "../contexts/AuthContext";
import { Badge, Card } from "../components/UiPrimitives";

export function AuthPanel({ compact = false }: { compact?: boolean }) {
  const {
    session,
    profile,
    loading,
    authError,
    supabaseReady,
    serverFlags,
    signInWithMagicLink,
    signInWithPassword,
    signUpWithPassword,
    signOut,
    refreshProfile,
  } = useAuth();

  const [mode, setMode] = useState<"magic" | "password" | "signup">("magic");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fullName, setFullName] = useState("");
  const [companyName, setCompanyName] = useState("");
  const [status, setStatus] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);

  if (!supabaseReady) {
    return (
      <Card className="p-5">
        <div className="flex items-start gap-3">
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-amber-700 dark:border-amber-800 dark:bg-amber-950/50 dark:text-amber-300">
            <ShieldCheck className="h-4 w-4" />
          </div>
          <div className="space-y-1.5 text-sm">
            <h2 className="font-semibold text-zinc-950 dark:text-zinc-50">
              Supabase Auth Not Configured Yet
            </h2>
            <p className="text-xs leading-relaxed text-zinc-600 dark:text-zinc-400">
              Career Hub accounts, private resume storage, ATS analysis, and HR chat require{" "}
              <code className="rounded bg-zinc-100 px-1 py-0.5 dark:bg-zinc-800">VITE_SUPABASE_URL</code>{" "}
              and{" "}
              <code className="rounded bg-zinc-100 px-1 py-0.5 dark:bg-zinc-800">VITE_SUPABASE_ANON_KEY</code>{" "}
              on the frontend, plus{" "}
              <code className="rounded bg-zinc-100 px-1 py-0.5 dark:bg-zinc-800">SUPABASE_URL</code> and{" "}
              <code className="rounded bg-zinc-100 px-1 py-0.5 dark:bg-zinc-800">SUPABASE_ANON_KEY</code>{" "}
              on FastAPI.
            </p>
            <p className="text-[11px] text-zinc-500 dark:text-zinc-400">
              Server auth mode:{" "}
              <span className="font-mono font-medium">{serverFlags.auth_mode}</span> · Existing DAA/DBMS matching engine remains available in the workspace.
            </p>
          </div>
        </div>
      </Card>
    );
  }

  if (loading) {
    return (
      <Card className="p-5 text-xs text-zinc-500 dark:text-zinc-400">
        Checking session…
      </Card>
    );
  }

  if (session && profile) {
    const submitHrRequest = async (e: React.FormEvent) => {
      e.preventDefault();
      if (companyName.trim().length < 2) {
        setStatus({ kind: "err", text: "Enter your company name (at least 2 characters)." });
        return;
      }
      setBusy(true);
      setStatus(null);
      try {
        await api.requestHrVerification(companyName.trim());
        await refreshProfile();
        setCompanyName("");
        setStatus({ kind: "ok", text: "HR verification requested. An admin will review your account." });
      } catch (err) {
        setStatus({ kind: "err", text: err instanceof Error ? err.message : "Request failed." });
      } finally {
        setBusy(false);
      }
    };

    return (
      <Card className={compact ? "p-4" : "p-5"}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <UserCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              <span className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
                {profile.full_name || profile.email || "Signed-in User"}
              </span>
              <Badge tone={profile.role === "admin" ? "indigo" : profile.role === "hr" ? "emerald" : "slate"}>
                {profile.role.toUpperCase()}
              </Badge>
              {profile.hr_status !== "none" && (
                <Badge tone={profile.hr_status === "verified" ? "emerald" : profile.hr_status === "pending" ? "amber" : "rose"}>
                  HR {profile.hr_status}
                </Badge>
              )}
            </div>
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              {profile.email} {profile.company_name ? `· ${profile.company_name}` : ""}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void signOut()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-white px-3 py-1.5 text-xs font-medium text-zinc-700 hover:bg-zinc-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-500 dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-200 dark:hover:bg-zinc-800"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign out
          </button>
        </div>

        {!compact && profile.role === "student" && (profile.hr_status === "none" || profile.hr_status === "rejected") && (
          <form onSubmit={submitHrRequest} className="mt-4 flex flex-wrap items-center gap-2 border-t border-zinc-200 pt-3 dark:border-zinc-800">
            <span className="text-xs text-zinc-500 dark:text-zinc-400">Recruiter / HR?</span>
            <input
              type="text"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
              placeholder="Company name"
              maxLength={120}
              aria-label="Company name for HR verification"
              className="rounded-lg border border-zinc-300 bg-white px-2.5 py-1 text-xs text-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
            />
            <button
              type="submit"
              disabled={busy}
              className="rounded-lg border border-zinc-300 bg-zinc-900 px-3 py-1 text-xs font-medium text-white hover:bg-zinc-800 disabled:opacity-50 dark:border-zinc-600 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
            >
              Request HR verification
            </button>
          </form>
        )}
        {status && (
          <p
            role="status"
            className={`mt-2 text-xs ${
              status.kind === "ok"
                ? "text-emerald-700 dark:text-emerald-400"
                : "text-rose-600 dark:text-rose-400"
            }`}
          >
            {status.text}
          </p>
        )}
      </Card>
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) {
      setStatus({ kind: "err", text: "Enter your email address." });
      return;
    }
    setBusy(true);
    setStatus(null);
    try {
      if (mode === "magic") {
        await signInWithMagicLink(email);
        setStatus({ kind: "ok", text: "Sign-in link sent. Check your inbox." });
      } else if (mode === "password") {
        await signInWithPassword(email, password);
        setStatus({ kind: "ok", text: "Signed in successfully." });
      } else {
        const msg = await signUpWithPassword(email, password, fullName || email.split("@")[0]);
        setStatus({ kind: "ok", text: msg });
      }
    } catch (err) {
      setStatus({ kind: "err", text: err instanceof Error ? err.message : "Authentication failed." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-zinc-950 dark:text-zinc-50">
            Sign in to AllocIQ Career Platform
          </h2>
          <p className="text-xs text-zinc-500 dark:text-zinc-400">
            New accounts start as <span className="font-medium">student</span>. Only admins can grant HR or admin roles.
          </p>
        </div>
        <div className="inline-flex rounded-lg border border-zinc-200 bg-zinc-50 p-0.5 text-xs dark:border-zinc-800 dark:bg-zinc-900">
          {(["magic", "password", "signup"] as const).map((tab) => (
            <button
              key={tab}
              type="button"
              onClick={() => {
                setMode(tab);
                setStatus(null);
              }}
              className={`rounded-md px-2.5 py-1 font-medium transition ${
                mode === tab
                  ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                  : "text-zinc-600 hover:text-zinc-950 dark:text-zinc-400 dark:hover:text-zinc-100"
              }`}
            >
              {tab === "magic" ? "Magic Link" : tab === "password" ? "Password" : "Create Account"}
            </button>
          ))}
        </div>
      </div>

      <form onSubmit={handleSubmit} className="grid gap-3 sm:grid-cols-2">
        {mode === "signup" && (
          <input
            type="text"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Full name"
            maxLength={100}
            aria-label="Full name"
            className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
          />
        )}
        <input
          type="email"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@college.edu"
          aria-label="Email address"
          className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
        />
        {mode !== "magic" && (
          <input
            type="password"
            required
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="Password (min 8 characters)"
            aria-label="Password"
            className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-500 dark:border-zinc-700 dark:bg-zinc-950 dark:text-zinc-100"
          />
        )}
        <button
          type="submit"
          disabled={busy}
          className="inline-flex items-center justify-center gap-2 rounded-lg bg-zinc-900 px-4 py-2 text-sm font-medium text-white transition hover:bg-zinc-800 disabled:opacity-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-zinc-500 dark:bg-zinc-100 dark:text-zinc-900 dark:hover:bg-zinc-200"
        >
          {mode === "magic" ? <Mail className="h-4 w-4" /> : <KeyRound className="h-4 w-4" />}
          {busy
            ? "Please wait…"
            : mode === "magic"
            ? "Email sign-in link"
            : mode === "password"
            ? "Sign in"
            : "Create student account"}
        </button>
      </form>

      {(status || authError) && (
        <p
          role="status"
          className={`mt-3 text-xs ${
            status?.kind === "ok"
              ? "text-emerald-700 dark:text-emerald-400"
              : "text-rose-600 dark:text-rose-400"
          }`}
        >
          {status?.text || authError}
        </p>
      )}
    </Card>
  );
}
