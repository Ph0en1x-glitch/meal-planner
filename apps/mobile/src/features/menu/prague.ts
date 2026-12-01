/**
 * The plan's calendar is Prague's (docs/backend.md: day 0 is the day after the request, Prague
 * calendar), so "today" and the time of day are read in Europe/Prague whatever the device zone.
 */
const TZ = "Europe/Prague";
let dateFmt: Intl.DateTimeFormat | null = null;
let hourFmt: Intl.DateTimeFormat | null = null;

/** Today's date in Prague, `YYYY-MM-DD`. */
export function pragueToday(now = new Date()): string {
  dateFmt ??= new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
  return dateFmt.format(now);
}

/** The hour (0–23) in Prague. */
export function pragueHour(now = new Date()): number {
  hourFmt ??= new Intl.DateTimeFormat("en-CA", { timeZone: TZ, hour: "numeric", hourCycle: "h23" });
  return Number(hourFmt.format(now)) % 24;
}

/** A `YYYY-MM-DD` date `days` calendar days later (or earlier). */
export function addDays(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y ?? 1970, (m ?? 1) - 1, (d ?? 1) + days)).toISOString().slice(0, 10);
}
