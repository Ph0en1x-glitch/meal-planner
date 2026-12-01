import type { Language } from "../../i18n";

/** Whole crowns with the language's grouping ("1 092" in ru/cs, "1,092" in en). */
export function formatAmount(value: number, lang: Language): string {
  return new Intl.NumberFormat(lang, { maximumFractionDigits: 0 }).format(Math.round(value));
}

export const capitalize = (s: string) => (s ? s[0]!.toLocaleUpperCase() + s.slice(1) : s);

/** "Среда, 9 декабря" / "Středa 9. prosince" / "Wednesday, December 9". */
export function longToday(lang: Language, now = new Date()): string {
  try {
    return capitalize(new Intl.DateTimeFormat(lang, { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Prague" }).format(now));
  } catch {
    return now.toDateString();
  }
}
