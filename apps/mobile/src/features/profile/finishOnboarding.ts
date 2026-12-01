import { getAuthState, signInAnonymously } from "../../auth/auth";
import { generatePlan } from "../../data/api/plan";
import { updateProfile } from "../../data/api/profile";
import { getDraft, resetDraft } from "./onboardingDraft";
import { markOnboardingDone } from "./onboardingFlag";

/**
 * Last onboarding step: make sure there is a (anonymous) user, write the collected answers, generate
 * the first week, then remember that onboarding is done. Throws (ApiError) without setting the flag.
 */
export async function finishOnboarding(): Promise<void> {
  if (getAuthState().status !== "signedIn") await signInAnonymously();
  await updateProfile(getDraft());
  await generatePlan();
  await markOnboardingDone();
  resetDraft();
}
