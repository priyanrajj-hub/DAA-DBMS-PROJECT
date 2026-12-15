import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { setSupabaseTokenGetter } from "../api/client";
import { supabase, supabaseConfigured } from "../lib/supabase";

export type UserRole =
  | "student"
  | "hr"
  | "trainer"
  | "coordinator"
  | "placement_officer"
  | "professor"
  | "principal"
  | "admin";
export type HrStatus = "none" | "pending" | "verified" | "rejected";

export interface CareerProfile {
  id: string;
  email: string | null;
  role: UserRole;
  hr_status: HrStatus;
  full_name: string;
  company_name: string;
  headline: string;
  portfolio_url: string;
  github_url: string;
  email_visible: boolean;
  ai_consent: boolean;
  ai_consent_at: string | null;
}

export interface PublicHealthFlags {
  auth_mode: "supabase" | "local_demo";
  supabase_configured: boolean;
  ai_configured: boolean;
}

interface AuthContextValue {
  session: Session | null;
  profile: CareerProfile | null;
  loading: boolean;
  authError: string | null;
  supabaseReady: boolean;
  serverFlags: PublicHealthFlags;
  signInWithMagicLink: (email: string) => Promise<void>;
  signInWithPassword: (email: string, password: string) => Promise<void>;
  signUpWithPassword: (email: string, password: string, fullName: string) => Promise<string>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  clearAuthError: () => void;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<CareerProfile | null>(null);
  const [loading, setLoading] = useState<boolean>(supabaseConfigured);
  const [authError, setAuthError] = useState<string | null>(null);
  const [serverFlags, setServerFlags] = useState<PublicHealthFlags>({
    auth_mode: "local_demo",
    supabase_configured: supabaseConfigured,
    ai_configured: false,
  });

  const tokenRef = useRef<string | null>(null);
  tokenRef.current = session?.access_token ?? null;

  useEffect(() => {
    setSupabaseTokenGetter(() => tokenRef.current);
    return () => setSupabaseTokenGetter(null);
  }, []);

  useEffect(() => {
    fetch("/api/health")
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data && (data.auth_mode === "supabase" || data.auth_mode === "local_demo")) {
          setServerFlags({
            auth_mode: data.auth_mode,
            supabase_configured: Boolean(data.supabase_configured),
            ai_configured: Boolean(data.ai_configured),
          });
        }
      })
      .catch(() => {
        // Non-fatal fallback; local_demo assumed until health responds.
      });
  }, []);

  const loadProfileForSession = useCallback(async (activeSession: Session | null) => {
    if (!supabase || !activeSession) {
      setProfile(null);
      return;
    }
    const { data, error } = await supabase
      .from("profiles")
      .select(
        "id,role,hr_status,full_name,company_name,headline,portfolio_url,github_url,email_visible,ai_consent,ai_consent_at"
      )
      .eq("id", activeSession.user.id)
      .maybeSingle();

    if (error) {
      setAuthError(`Could not load profile: ${error.message}`);
      setProfile(null);
      return;
    }

    if (data) {
      setProfile({
        id: data.id,
        email: activeSession.user.email ?? null,
        role: (data.role as UserRole) || "student",
        hr_status: (data.hr_status as HrStatus) || "none",
        full_name: data.full_name || "",
        company_name: data.company_name || "",
        headline: data.headline || "",
        portfolio_url: data.portfolio_url || "",
        github_url: data.github_url || "",
        email_visible: Boolean(data.email_visible),
        ai_consent: Boolean(data.ai_consent),
        ai_consent_at: data.ai_consent_at ?? null,
      });
      setAuthError(null);
    } else {
      // Create minimal student profile if trigger hasn't fired yet.
      const fallbackName = (activeSession.user.email || "Student").split("@")[0].slice(0, 80);
      const { error: insErr } = await supabase
        .from("profiles")
        .insert({ id: activeSession.user.id, full_name: fallbackName });
      if (insErr) {
        setAuthError(`Profile setup failed: ${insErr.message}`);
        setProfile(null);
        return;
      }
      await loadProfileForSession(activeSession);
    }
  }, []);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }
    let mounted = true;
    void supabase.auth.getSession().then(async ({ data, error }) => {
      if (!mounted) return;
      if (error) setAuthError(error.message);
      setSession(data.session);
      await loadProfileForSession(data.session);
      if (mounted) setLoading(false);
    });

    const { data: sub } = supabase.auth.onAuthStateChange((_event, nextSession) => {
      setSession(nextSession);
      tokenRef.current = nextSession?.access_token ?? null;
      void loadProfileForSession(nextSession);
    });

    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, [loadProfileForSession]);

  const signInWithMagicLink = useCallback(async (email: string) => {
    if (!supabase) throw new Error("Supabase is not configured.");
    setAuthError(null);
    const { error } = await supabase.auth.signInWithOtp({
      email: email.trim(),
      options: { emailRedirectTo: window.location.origin },
    });
    if (error) throw error;
  }, []);

  const signInWithPassword = useCallback(async (email: string, password: string) => {
    if (!supabase) throw new Error("Supabase is not configured.");
    setAuthError(null);
    const { error } = await supabase.auth.signInWithPassword({
      email: email.trim(),
      password,
    });
    if (error) throw error;
  }, []);

  const signUpWithPassword = useCallback(
    async (email: string, password: string, fullName: string) => {
      if (!supabase) throw new Error("Supabase is not configured.");
      setAuthError(null);
      const { data, error } = await supabase.auth.signUp({
        email: email.trim(),
        password,
        options: {
          emailRedirectTo: window.location.origin,
          data: { full_name: fullName.trim() },
        },
      });
      if (error) throw error;
      if (!data.session) {
        return "Account created. Check your email to confirm your address before signing in.";
      }
      return "Account created and signed in.";
    },
    []
  );

  const signOut = useCallback(async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    setSession(null);
    setProfile(null);
    tokenRef.current = null;
  }, []);

  const refreshProfile = useCallback(async () => {
    await loadProfileForSession(session);
  }, [loadProfileForSession, session]);

  const value = useMemo<AuthContextValue>(
    () => ({
      session,
      profile,
      loading,
      authError,
      supabaseReady: supabaseConfigured,
      serverFlags,
      signInWithMagicLink,
      signInWithPassword,
      signUpWithPassword,
      signOut,
      refreshProfile,
      clearAuthError: () => setAuthError(null),
    }),
    [
      session,
      profile,
      loading,
      authError,
      serverFlags,
      signInWithMagicLink,
      signInWithPassword,
      signUpWithPassword,
      signOut,
      refreshProfile,
    ]
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
