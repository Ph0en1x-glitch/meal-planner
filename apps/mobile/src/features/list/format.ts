import type { TFunction } from "i18next";

import type { ShoppingItem } from "../../data/api/shopping";
import type { Member } from "../../data/api/family";
import type { Unit } from "../../data/types";
import type { Language } from "../../i18n";

/** Departments in the order of a walk through a Czech supermarket; unknown ones come last. */
export const DEPARTMENT_ORDER = [
  "produce", "bakery", "dairy", "meat", "fish", "frozen", "dry", "canned", "sauces", "spices", "sweets", "drinks",
] as const;
export const KNOWN_DEPARTMENTS: readonly string[] = DEPARTMENT_ORDER;

export type DepartmentGroup = { department: string; items: ShoppingItem[] };

const rank = (d: string) => {
  const i = KNOWN_DEPARTMENTS.indexOf(d);
  return i === -1 ? KNOWN_DEPARTMENTS.length : i;
};

/** Items grouped by department in DEPARTMENT_ORDER (unknown departments last, by name); item order kept. */
export function groupByDepartment(items: readonly ShoppingItem[]): DepartmentGroup[] {
  const groups = new Map<string, ShoppingItem[]>();
  for (const item of items) {
    const list = groups.get(item.department);
    if (list) list.push(item);
    else groups.set(item.department, [item]);
  }
  return [...groups.entries()]
    .sort(([a], [b]) => rank(a) - rank(b) || (a < b ? -1 : a > b ? 1 : 0))
    .map(([department, list]) => ({ department, items: list }));
}

export type ListSummary = { total: number; checked: number; left: number; leftCzk: number };

/** Counts and the cost of what is still to buy (unchecked items). */
export function summarize(items: readonly ShoppingItem[]): ListSummary {
  let checked = 0;
  let leftCzk = 0;
  for (const i of items) {
    if (i.checked) checked++;
    else leftCzk += i.cost_czk;
  }
  return { total: items.length, checked, left: items.length - checked, leftCzk };
}

type T = TFunction;

const decimal = (n: number, lang: Language) => {
  const s = String(Math.round(n * 10) / 10);
  return lang === "en" ? s : s.replace(".", ",");
};

/** 250 g → "250 г", 2000 g → "2 кг", 1500 ml → "1,5 л", 10 pcs → "10 шт". */
export function formatQuantity(n: number, unit: Unit, t: T, lang: Language): string {
  if (unit !== "pcs" && n >= 1000) return `${decimal(n / 1000, lang)} ${t(unit === "g" ? "list.units.kg" : "list.units.l")}`;
  return `${decimal(n, lang)} ${t(`list.units.${unit}`)}`;
}

/** The packs to buy: "250 г × 2", "1 л + 500 мл"; without packs (no price) the needed amount. */
export function packsText(item: ShoppingItem, t: T, lang: Language): string {
  const unit = item.product?.unit ?? "g";
  if (item.packs.length === 0) return formatQuantity(item.needed, unit, t, lang);
  return item.packs
    .map((p) => `${formatQuantity(p.size, unit, t, lang)}${p.count > 1 ? ` × ${p.count}` : ""}`)
    .join(" + ");
}

export const itemName = (item: ShoppingItem, lang: Language) => item.product?.name[lang] ?? item.product_id;

/** The first letter, upper-cased, or "?" when there is none. */
export const initialOf = (s: string | null | undefined) => {
  const c = s?.trim()[0];
  return c ? c.toLocaleUpperCase() : "?";
};

/**
 * How a member is named: the display name; without one, an initial from the email (known only for
 * the current user), else "?".
 */
export function memberLabel(member: Member | undefined, myEmail: string | null): string {
  if (member?.displayName?.trim()) return member.displayName.trim();
  return initialOf(member?.isMe ? myEmail : null);
}
