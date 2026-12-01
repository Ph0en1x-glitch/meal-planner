/**
 * The plan's calendar is Prague's (docs/backend.md: day 0 is the day after the request, Prague
 * calendar), so "today" and the time of day are read in Europe/Prague whatever the device zone.
 */
const TZ = "Europe/Prague";
let dateFmt: Intl.DateTimeFormat | null = null;
let hourFmt: Intl.DateTimeFormat | null = null;

const DATE_SHAPE = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Today's date in Prague, `YYYY-MM-DD`. Built from formatToParts (year, month, day), not from the
 * formatted string, whose shape depends on the engine's locale data ("en-CA" is not ISO everywhere).
 * If the parts do not give a valid date (an engine without time-zone data), falls back to UTC + the
 * Prague offset estimate (CET/CEST), so the app still shows a date.
 */
export function pragueToday(now = new Date(), fmt: Pick<Intl.DateTimeFormat, "formatToParts"> | null = null): string {
  dateFmt ??= new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" });
  try {
    const parts = (fmt ?? dateFmt).formatToParts(now);
    const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
    const date = `${get("year").padStart(4, "0")}-${get("month").padStart(2, "0")}-${get("day").padStart(2, "0")}`;
    if (DATE_SHAPE.test(date) && isRealDate(date)) return date;
  } catch {
    // fall through
  }
  return fallbackPragueDate(now);
}

/** A calendar date that exists (2026-02-30 and 0000-00-00 do not). */
function isRealDate(date: string): boolean {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  return y >= 1970 && new Date(Date.UTC(y, m - 1, d)).toISOString().slice(0, 10) === date;
}

/** Prague is UTC+1, and UTC+2 from the last Sunday of March to the last Sunday of October (01:00 UTC). */
function fallbackPragueDate(now: Date): string {
  const y = now.getUTCFullYear();
  const lastSunday = (month: number) => {
    const d = new Date(Date.UTC(y, month + 1, 0, 1));
    d.setUTCDate(d.getUTCDate() - d.getUTCDay());
    return d.getTime();
  };
  const summer = now.getTime() >= lastSunday(2) && now.getTime() < lastSunday(9);
  return new Date(now.getTime() + (summer ? 2 : 1) * 3600_000).toISOString().slice(0, 10);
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
