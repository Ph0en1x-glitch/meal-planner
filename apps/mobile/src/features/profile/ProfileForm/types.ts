import type { ProfileValues } from "../defaults";

export type SectionProps = {
  value: ProfileValues;
  onChange: (patch: Partial<ProfileValues>) => void;
};

/** Toggle `id` in a list, keeping the original order. */
export const toggle = <T,>(list: readonly T[], id: T): T[] => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);

/** 1500 → "1 500 Kč" (no-break spaces), the format the mockups use in every language. */
export const formatCzk = (n: number) => `${String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ")} Kč`;
