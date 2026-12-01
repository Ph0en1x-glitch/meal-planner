const prague = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Europe/Prague", year: "numeric", month: "2-digit", day: "2-digit",
});

/** Current calendar date in Europe/Prague as YYYY-MM-DD. */
export function pragueToday(now: Date): string {
  return prague.format(now);
}

/** Calendar arithmetic on ISO dates (UTC, so no DST drift). */
export function minusDays(isoDate: string, days: number): string {
  const d = new Date(`${isoDate}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - days);
  return d.toISOString().slice(0, 10);
}

export function plusDays(isoDate: string, days: number): string {
  return minusDays(isoDate, -days);
}
