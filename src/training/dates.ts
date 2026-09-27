export const DAY_MS = 86_400_000;

/** 0 = Sunday, 1 = Monday. */
export type WeekStart = 0 | 1;

/** Local midnight of the given instant. */
export function startOfDay(time: number): number {
  const date = new Date(time);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** Local midnight of the first day of the week containing `time`. */
export function startOfWeek(time: number, weekStartsOn: WeekStart = 1): number {
  const date = new Date(time);
  const offset = (date.getDay() - weekStartsOn + 7) % 7;
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() - offset).getTime();
}

/** Adds calendar days in local time (robust to daylight-saving transitions). */
export function addDays(time: number, days: number): number {
  const date = new Date(time);
  return new Date(
    date.getFullYear(),
    date.getMonth(),
    date.getDate() + days,
    date.getHours(),
    date.getMinutes(),
    date.getSeconds(),
    date.getMilliseconds(),
  ).getTime();
}

/** Number of local calendar days from `from` to `to` (0 when both fall on the same day). */
export function calendarDaysBetween(from: number, to: number): number {
  return Math.round((startOfDay(to) - startOfDay(from)) / DAY_MS);
}

/** Local calendar date as YYYY-MM-DD. */
export function toLocalDateString(time: number): string {
  const date = new Date(time);
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}
