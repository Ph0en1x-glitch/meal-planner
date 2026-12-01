import type { AuthState } from "../../auth/auth";

/**
 * Root routing: signed out, or onboarding not finished → `/onboarding`; otherwise the tabs.
 * `/onboarding/*` and `/family/join` (the family-code path) are reachable before onboarding.
 * Returns where to redirect, or null to stay (also while auth or the flag is loading).
 */
export function gateRedirect(auth: AuthState, onboardingDone: boolean | null, segments: readonly string[]): string | null {
  if (auth.status === "loading" || onboardingDone === null) return null;
  const top = segments[0];
  const inOnboarding = top === "onboarding";
  const onJoin = top === "family" && segments[1] === "join";
  const needsOnboarding = auth.status === "signedOut" || !onboardingDone;
  if (needsOnboarding) return inOnboarding || onJoin ? null : "/onboarding";
  return inOnboarding ? "/menu" : null;
}
