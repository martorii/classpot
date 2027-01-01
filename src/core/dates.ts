// Days are written as 2027-01-31, and always mean days on a gym's own calendar.

/** What a clock in that time zone shows, as 2027-01-31T18:00. */
export function localDateTime(moment: Date, timeZone: string): string {
  // Swedish writes dates this way round.
  const options = { timeZone, dateStyle: "short", timeStyle: "short" } as const;
  return new Intl.DateTimeFormat("sv-SE", options).format(moment).replace(" ", "T");
}

export function localDay(moment: Date, timeZone: string): string {
  return localDateTime(moment, timeZone).slice(0, 10);
}

/** Midday in UTC, so that showing it in UTC always gives the same day. */
export function dayToDate(day: string): Date {
  return new Date(`${day}T12:00:00Z`);
}

export function addDays(day: string, count: number): string {
  const date = dayToDate(day);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

/** The Monday of that day's week. */
export function startOfWeek(day: string): string {
  return addDays(day, -((dayToDate(day).getUTCDay() + 6) % 7));
}

/** The day, if it is written correctly and exists. */
export function parseDay(value: unknown): string | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const date = dayToDate(value);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value) ? value : null;
}
