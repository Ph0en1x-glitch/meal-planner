import type { ProfileSection } from "../defaults";
import { AllergiesSection } from "./AllergiesSection";
import { BudgetSection } from "./BudgetSection";
import { HouseholdSection } from "./HouseholdSection";
import { MealsSection } from "./MealsSection";
import { TastesSection } from "./TastesSection";
import type { SectionProps } from "./types";

export type { ProfileSection } from "../defaults";
export type { SectionProps as ProfileFormProps } from "./types";

const SECTIONS = {
  household: HouseholdSection,
  meals: MealsSection,
  allergies: AllergiesSection,
  tastes: TastesSection,
  budget: BudgetSection,
} as const;

/**
 * One section of the household profile, controlled: `value` is a complete profile (fill gaps with
 * PROFILE_DEFAULTS), `onChange` receives only the changed fields. Used by the onboarding steps and by
 * Family → Settings (which saves the patch with `updateProfile`).
 */
export function ProfileForm({ section, ...props }: SectionProps & { section: ProfileSection }) {
  const Section = SECTIONS[section];
  return <Section {...props} />;
}
