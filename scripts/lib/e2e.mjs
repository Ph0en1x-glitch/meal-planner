// Pure helpers for scripts/app-e2e.mjs (unit-tested in e2e.test.mjs).

export const slotsOf = (plan) => plan.days.flatMap((d) => d.slots);

/** First cook slot of a plan, or undefined. */
export const findCookSlot = (plan) => slotsOf(plan).find((s) => s.kind === "cook");

/** Recipe id of a slot, and of the slots that eat its dish as leftovers. */
export const leftoversOf = (plan, day, meal) =>
  slotsOf(plan).filter((s) => s.kind === "leftover" && s.cookOf?.day === day && s.cookOf?.meal === meal);

/** True when the cook slot holds `recipeId` and every leftover of it holds the same recipe (and there is one). */
export function leftoversFollow(plan, day, meal, recipeId) {
  const cook = slotsOf(plan).find((s) => s.kind === "cook" && s.day === day && s.meal === meal);
  const left = leftoversOf(plan, day, meal);
  return !!cook && cook.recipeId === recipeId && left.every((s) => s.recipeId === recipeId);
}

/** Collects check results; `failures` lists the labels that did not hold. */
export function createChecks(log = () => {}) {
  const failures = [];
  return {
    failures,
    check(label, cond, detail = "") {
      log(`${cond ? "ok  " : "FAIL"} ${label}${!cond && detail ? ` (${detail})` : ""}`);
      if (!cond) failures.push(label);
      return cond;
    },
  };
}

/** Strips anything that is not a UUID character, for safe interpolation into SQL. */
export const safeUuid = (id) => String(id ?? "").replace(/[^0-9a-f-]/gi, "");

/** Redacts JWT-looking tokens from a message before it is printed. */
export const redact = (s) => String(s).replace(/eyJ[\w-]+\.[\w-]+\.[\w-]+/g, "<token>");
