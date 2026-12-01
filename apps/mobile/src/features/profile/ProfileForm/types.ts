import type { ProfileValues } from "../defaults";

export type SectionProps = {
  value: ProfileValues;
  onChange: (patch: Partial<ProfileValues>) => void;
};

/** Toggle `id` in a list, keeping the original order. */
export const toggle = <T,>(list: readonly T[], id: T): T[] => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

