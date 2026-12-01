import { getAuthState, signInAnonymously } from "../../auth/auth";
import { generatePlan, getPlan } from "../../data/api/plan";
import { updateProfile } from "../../data/api/profile";
import { getDraft, resetDraft } from "./onboardingDraft";
import { markOnboardingDone } from "./onboardingFlag";

/**
 * Last onboarding step: make sure there is a (anonymous) user, write the collected answers, generate
 * the first week, then remember that onboarding is done. Throws (ApiError) without setting the flag.
 * A household that already has a current plan keeps it (no generatePlan) unless `newPlan` is set:
 * onboarding never replaces a family's week by accident.
 */
export async function finishOnboarding({ newPlan = false }: { newPlan?: boolean } = {}): Promise<void> {
  if (getAuthState().status !== "signedIn") await signInAnonymously();
  await updateProfile(getDraft());
  const existing = newPlan ? null : await getPlan();
  if (!existing) await generatePlan();
  await markOnboardingDone();
  resetDraft();
}
