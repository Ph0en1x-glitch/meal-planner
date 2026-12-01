import { useSyncExternalStore } from "react";

import { type ProfileSection, type ProfileValues, SECTION_FIELDS } from "./defaults";

/**
 * Answers collected during onboarding: only the fields the user touched, so untouched ones keep the
 * server defaults. Kept outside React so it survives the AuthProvider remount that signing in causes.
 */
export type ProfileDraft = Partial<ProfileValues>;

let draft: ProfileDraft = {};
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());

export const getDraft = (): ProfileDraft => draft;

export function setDraft(patch: ProfileDraft): void {
  draft = { ...draft, ...patch };
  emit();
}

/** Forget a section's answers (the step was skipped). */
export function clearSection(section: ProfileSection): void {
  const next = { ...draft };
  for (const k of SECTION_FIELDS[section]) delete next[k];
  draft = next;
  emit();
}

export function resetDraft(): void {
  draft = {};
  emit();
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useDraft(): ProfileDraft {
  return useSyncExternalStore(subscribe, getDraft, getDraft);
}
