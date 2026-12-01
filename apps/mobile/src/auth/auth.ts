import type { Session } from "@supabase/supabase-js";
import { useSyncExternalStore } from "react";
import { AppState, Platform } from "react-native";

import { ApiError } from "../data/errors";
import type { Language } from "../i18n";
import { supabase } from "../lib/supabase";

/**
 * The only module that talks to `supabase.auth`.
 * Future providers go here:
 *   // signInWithApple(): Promise<void>   — expo-apple-authentication + signInWithIdToken({ provider: "apple" })
 *   // signInWithGoogle(): Promise<void>  — signInWithIdToken({ provider: "google" })
 */
export type Lang = Language;

export type AuthState =
  | { status: "loading" }
  | { status: "signedOut" }
  | { status: "signedIn"; userId: string; isAnonymous: boolean; email: string | null };

let state: AuthState = { status: "loading" };
const listeners = new Set<() => void>();

function setState(next: AuthState) {
  const same =
    next.status === state.status &&
    (next.status !== "signedIn" ||
      (state.status === "signedIn" &&
        next.userId === state.userId &&
        next.isAnonymous === state.isAnonymous &&
        next.email === state.email));
  if (same) return;
  state = next;
  listeners.forEach((l) => l());
}

export function authStateFromSession(session: Session | null): AuthState {
  if (!session?.user) return { status: "signedOut" };
  const u = session.user;
  return { status: "signedIn", userId: u.id, isAnonymous: u.is_anonymous ?? false, email: u.email || null };
}

export function getAuthState(): AuthState {
  return state;
}

export function subscribeAuth(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useAuth(): AuthState {
  return useSyncExternalStore(subscribeAuth, getAuthState, getAuthState);
}

/** Start following the stored session (fires INITIAL_SESSION) and refresh tokens while in the foreground. */
export function initAuth(): () => void {
  const { data } = supabase.auth.onAuthStateChange((_event, session) => setState(authStateFromSession(session)));
  let appState: { remove(): void } | undefined;
  if (Platform.OS !== "web") {
    appState = AppState.addEventListener("change", (s) => {
      if (s === "active") void supabase.auth.startAutoRefresh();
      else void supabase.auth.stopAutoRefresh();
    });
  }
  return () => {
    data.subscription.unsubscribe();
    appState?.remove();
  };
}

type AuthErr = { code?: string; status?: number; message?: string; name?: string } | null;

function check(error: AuthErr): void {
  if (!error) return;
  if (error.name === "AuthRetryableFetchError" || error.status === 0) throw new ApiError("network", 0, error.message);
  throw new ApiError(error.code || "auth_error", error.status, error.message);
}

async function currentUserIsAnonymous(): Promise<boolean> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user?.is_anonymous === true;
}

const normEmail = (email: string) => email.trim().toLowerCase();

export async function signInAnonymously(): Promise<void> {
  const { error } = await supabase.auth.signInAnonymously();
  check(error);
}

/**
 * Send a 6-digit code. An anonymous user is upgraded in place (same user id, data kept): updateUser
 * with the email sends the "email change" template; `data.lang` (user metadata) picks its language.
 * Otherwise a sign-in/sign-up code with the "magic link" template (`data.lang` applies to new users).
 * Error codes include `email_exists` (upgrade to an email that already has an account) and
 * `over_email_send_rate_limit`.
 */
export async function sendEmailCode(email: string, lang: Lang): Promise<void> {
  const e = normEmail(email);
  if (await currentUserIsAnonymous()) {
    const { error } = await supabase.auth.updateUser({ email: e, data: { lang } }, { emailRedirectTo: undefined });
    check(error);
    return;
  }
  const { error } = await supabase.auth.signInWithOtp({ email: e, options: { shouldCreateUser: true, data: { lang } } });
  check(error);
}

/** Verify the code from sendEmailCode: `email_change` when upgrading an anonymous user, else `email`. */
export async function verifyEmailCode(email: string, code: string): Promise<void> {
  const type = (await currentUserIsAnonymous()) ? "email_change" : "email";
  const { error } = await supabase.auth.verifyOtp({ email: normEmail(email), token: code.trim(), type });
  check(error);
}

export async function signOut(): Promise<void> {
  const { error } = await supabase.auth.signOut();
  check(error);
}
