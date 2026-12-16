/** Returns true if `timeZone` is a zone name the runtime's Intl database knows. */
export function isValidTimeZone(timeZone: string): boolean {
  try {
    new Intl.DateTimeFormat('en-CA', { timeZone });
    return true;
  } catch {
    return false;
  }
}

/**
 * Calendar date (YYYY-MM-DD) of a Unix-seconds instant as seen in `timeZone`.
 * Streaks and heatmaps are computed from this, not from UTC, so a 6pm solve in
 * Los Angeles lands on the day the user actually experienced.
 */
export function localDate(atSeconds: number, timeZone: string): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(atSeconds * 1000));
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}
