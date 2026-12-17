import type { TodayMeal } from "../../data/api/today";
import type { Occasion } from "../../data/types";
import type { Language } from "../../i18n";
import { occasionsFor } from "../menu/NewMenuSheet";
import { pragueHour } from "../menu/prague";

/** The meal the questions start on: breakfast until 11, lunch until 15, then dinner (Prague time). */
export function defaultTodayMeal(now = new Date()): TodayMeal {
  const h = pragueHour(now);
  if (h < 11) return "breakfast";
  if (h < 15) return "lunch";
  return "dinner";
}

/** Occasions the meal can take (as in the week): breakfast only breakfast_in_bed, lunch and dinner the rest. */
export const occasionsForToday = (meal: TodayMeal): Occasion[] => occasionsFor(meal);

/** A swipe down rerolls past this distance (pt) … */
export const SWIPE_DISTANCE = 90;
/** … or on a flick this fast (pt/s) that travelled at least FLICK_MIN_DISTANCE. */
export const SWIPE_VELOCITY = 900;
const FLICK_MIN_DISTANCE = 24;
/** A tap may move this far (pt); more is a drag, never a tap (Android: a swipe must not open the recipe). */
export const TAP_MAX_DISTANCE = 10;

/** What a released downward drag of the today plate does. Pulling back up cancels. */
export function swipeDownOutcome(translationY: number, velocityY: number): "reroll" | "cancel" {
  "worklet";
  if (velocityY < -300) return "cancel";
  if (translationY >= SWIPE_DISTANCE) return "reroll";
  if (translationY >= FLICK_MIN_DISTANCE && velocityY >= SWIPE_VELOCITY) return "reroll";
  return "cancel";
}

/** "16 декабря" / "16. prosince" / "December 16" for a `YYYY-MM-DD` date. */
export function pickDateLabel(date: string, lang: Language): string {
  const [y, m, d] = date.split("-").map(Number);
  const when = new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1));
  try {
    return new Intl.DateTimeFormat(lang, { day: "numeric", month: "long", timeZone: "UTC" }).format(when);
  } catch {
    return date;
  }
}
