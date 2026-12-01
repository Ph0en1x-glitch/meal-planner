// Pure helpers for scripts/app-e2e.mjs (unit-tested in e2e.test.mjs).

export const slotsOf = (plan) => plan.days.flatMap((d) => d.slots);

/** First cook slot of a plan, or undefined. */
export const findCookSlot = (plan) => slotsOf(plan).find((s) => s.kind === "cook");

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
