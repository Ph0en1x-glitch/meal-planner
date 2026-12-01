import type { AuthChangeEvent, Session, User } from "@supabase/supabase-js";
import { useSyncExternalStore } from "react";
import { AppState, Platform } from "react-native";

import { ApiError } from "../data/errors";
import type { Language } from "../i18n";
import { AUTH_STORAGE_KEY, authStorage, supabase } from "../lib/supabase";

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

function fromUser(u: Pick<User, "id" | "is_anonymous" | "email">): AuthState {
  return { status: "signedIn", userId: u.id, isAnonymous: u.is_anonymous ?? false, email: u.email || null };
}

export function authStateFromSession(session: Session | null): AuthState {
  return session?.user ? fromUser(session.user) : { status: "signedOut" };
}

/** The session auth-js keeps in storage (possibly with an expired access token), or null. */
export async function readStoredSession(): Promise<Session | null> {
  try {
    const raw = await authStorage.getItem(AUTH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<Session> | null;
    return parsed?.user?.id ? (parsed as Session) : null;
  } catch {
    return null;
  }
}

/**
 * Map an auth event to the app's state. A session → signedIn. No session:
 * - SIGNED_OUT is an explicit sign-out → signedOut;
 * - otherwise (INITIAL_SESSION(null) when the token refresh failed offline at a cold start) the user
 *   is still signed in as long as auth-js kept the session in storage: auth-js removes it only when the
 *   refresh token is rejected, so a stored session means a transient failure, and the next refresh
 *   (autoRefresh on resume / reconnect) restores it. Empty storage → signedOut.
 */
export async function authStateForEvent(event: AuthChangeEvent, session: Session | null): Promise<AuthState> {
  if (session?.user) return fromUser(session.user);
  if (event === "SIGNED_OUT") return { status: "signedOut" };
  const stored = await readStoredSession();
  return stored ? fromUser(stored.user) : { status: "signedOut" };
}

const signOutListeners = new Set<(userId: string) => void>();

/** Called with the previous user id after an explicit sign-out (the SIGNED_OUT event). */
export function onSignedOut(listener: (userId: string) => void): () => void {
  signOutListeners.add(listener);
  return () => signOutListeners.delete(listener);
}

let eventSeq = 0;

/** Apply an auth event; a later event wins over an earlier one still reading storage. */
export async function handleAuthEvent(event: AuthChangeEvent, session: Session | null): Promise<void> {
  const seq = ++eventSeq;
  const prev = state;
  const next = await authStateForEvent(event, session);
  if (seq !== eventSeq) return;
  setState(next);
  if (event === "SIGNED_OUT" && prev.status === "signedIn") signOutListeners.forEach((l) => l(prev.userId));
}

/** Tests only: back to the initial loading state. */
export function resetAuthStateForTests(): void {
  eventSeq++;
  state = { status: "loading" };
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
  const { data } = supabase.auth.onAuthStateChange((event, session) => {
    // Not awaited: auth-js holds its lock while callbacks run.
    void handleAuthEvent(event, session);
  });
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

function toApiError(error: NonNullable<AuthErr>): ApiError {
  if (error.name === "AuthRetryableFetchError" || error.status === 0) return new ApiError("network", 0, error.message);
  // Older GoTrue versions answer an existing email with 422 and this message, without a code.
  if (error.code === "email_exists" || (error.status === 422 && /already (been )?registered/i.test(error.message ?? ""))) {
    return new ApiError("email_exists", 422, error.message);
  }
  return new ApiError(error.code || "auth_error", error.status, error.message);
}

function check(error: AuthErr): void {
  if (error) throw toApiError(error);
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
 * How an email code is used:
 * - "upgrade": the current anonymous user gets this email (same user id, data kept). Fails with
 *   ApiError("email_exists") when the email already has an account: offer "signIn" instead.
 * - "signIn": sign in to (or create) the account with this email. Works while an anonymous session
 *   exists; that session is replaced only when the code is verified (its data stays behind).
 */
export type EmailCodeMode = "upgrade" | "signIn";

/**
 * Send a 6-digit code. "upgrade" uses updateUser (the "email change" template), "signIn" uses
 * signInWithOtp (the "magic link" template). `data.lang` (user metadata) picks the template language;
 * for signIn it is stored only for a new user. Other error codes: `over_email_send_rate_limit`, `network`.
 */
export async function sendEmailCode(email: string, lang: Lang, mode: EmailCodeMode): Promise<void> {
  const e = normEmail(email);
  if (mode === "upgrade") {
    if (!(await currentUserIsAnonymous())) throw new ApiError("not_anonymous", undefined, "upgrade needs an anonymous session");
    const { error } = await supabase.auth.updateUser({ email: e, data: { lang } }, { emailRedirectTo: undefined });
    check(error);
    return;
  }
  const { error } = await supabase.auth.signInWithOtp({ email: e, options: { shouldCreateUser: true, data: { lang } } });
  check(error);
}

/** Verify the code from sendEmailCode with the same mode: `email_change` for upgrade, `email` for signIn. */
export async function verifyEmailCode(email: string, code: string, mode: EmailCodeMode): Promise<void> {
  const type = mode === "upgrade" ? "email_change" : "email";
  const { error } = await supabase.auth.verifyOtp({ email: normEmail(email), token: code.trim(), type });
  check(error);
}

export async function signOut(): Promise<void> {
  const { error } = await supabase.auth.signOut();
  check(error);
}
