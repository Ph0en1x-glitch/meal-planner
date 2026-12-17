import { useEffect, useState } from "react";

import { getAuthState, useAuth } from "../../auth/auth";
import { getPlan } from "../../data/api/plan";
import { todayGet } from "../../data/api/today";
import { markOnboardingDone, useOnboardingDone } from "./onboardingFlag";

/**
 * A signed-in email user without the onboarding flag (a reinstall, or "I have a family code" → account
 * → Back) may already belong to a set-up household. If it has a plan, or a dish of the day (a household
 * that only uses "today"), onboarding is done: mark the flag and return true, so onboarding never runs
 * over it. Anonymous users, neither, or offline → false.
 */
export async function adoptExistingHousehold(): Promise<boolean> {
  const auth = getAuthState();
  if (auth.status !== "signedIn" || auth.isAnonymous) return false;
  const plan = await getPlan().catch(() => null);
  if (!plan && !(await todayGet().catch(() => null))) return false;
  await markOnboardingDone(auth.userId);
  return true;
}

/**
 * The onboarding flag for the route gate. For a signed-in email user whose flag is not set it first
 * checks (once per user) whether the household already has a plan; null while checking.
 */
export function useGateOnboardingDone(): boolean | null {
  const auth = useAuth();
  const done = useOnboardingDone();
  const userId = auth.status === "signedIn" ? auth.userId : null;
  const eligible = auth.status === "signedIn" && !auth.isAnonymous && done === false;
  const [checked, setChecked] = useState<string | null>(null);

  useEffect(() => {
    if (!eligible || !userId || checked === userId) return;
    let live = true;
    void adoptExistingHousehold()
      .catch(() => false)
      .finally(() => {
        if (live) setChecked(userId);
      });
    return () => {
      live = false;
    };
  }, [eligible, userId, checked]);

  if (eligible && checked !== userId) return null;
  return done;
}
