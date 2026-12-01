import type { TFunction } from "i18next";

import type { Unit } from "../data/types";
import type { Language } from "../i18n";

/** Whole crowns grouped with no-break spaces: 1600 → "1 600 Kč". */
export const formatCzk = (n: number) => `${String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, " ")} Kč`;

/** One decimal at most, with the language's decimal mark ("1.5" in en, "1,5" in ru/cs). */
export function decimal(n: number, lang: Language): string {
  const s = String(Math.round(n * 10) / 10);
  return lang === "en" ? s : s.replace(".", ",");
}

/** 250 g → "250 г", 2000 g → "2 кг", 1500 ml → "1,5 л", 1.5 pcs → "1,5 шт" (`common.units.*`). */
export function formatQuantity(n: number, unit: Unit, t: TFunction, lang: Language): string {
  if (unit !== "pcs" && n >= 1000) return `${decimal(n / 1000, lang)} ${t(unit === "g" ? "common.units.kg" : "common.units.l")}`;
  return `${decimal(n, lang)} ${t(`common.units.${unit}`)}`;
}

/**
 * A sensible kitchen amount for a computed quantity: g and ml under 10 to the gram (at least 1, so a
 * pinch never rounds away), otherwise to 5; pcs to 0.5 (at least 0.5). Zero and below stay 0.
 */
export function roundQuantity(q: number, unit: Unit): number {
  if (!(q > 0)) return 0;
  if (unit === "pcs") return Math.max(0.5, Math.round(q * 2) / 2);
  if (q < 10) return Math.max(1, Math.round(q));
  return Math.round(q / 5) * 5;
}
