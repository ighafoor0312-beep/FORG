/**
 * Program dates are entered and shown in the program's own time zone (for example
 * "applications close 15 Feb, 23:59 Kabul time"), whatever the viewer's device says.
 */

/** Time zones offered in the program form. Others are kept if already set. */
export const COMMON_TIME_ZONES = [
  'Asia/Kabul', 'Asia/Tehran', 'Asia/Dushanbe', 'Asia/Tashkent', 'Asia/Karachi', 'Asia/Dubai',
  'Europe/Istanbul', 'Europe/Moscow', 'Europe/Berlin', 'Europe/London', 'America/New_York', 'UTC',
] as const;

/** Milliseconds the zone is ahead of UTC at the given instant. */
function zoneOffset(utcMs: number, timeZone: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit',
    }).formatToParts(new Date(utcMs)).map((p) => [p.type, p.value]),
  );
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return asUtc - Math.floor(utcMs / 1000) * 1000;
}

/** "2027-02-15T23:59" typed in `timeZone` → ISO instant, or null if empty or invalid. */
export function localInputToInstant(value: string, timeZone: string): string | null {
  const m = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/);
  if (!m) return null;
  const naive = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  let utc = naive - zoneOffset(naive, timeZone);
  utc = naive - zoneOffset(utc, timeZone); // second pass settles daylight-saving changes
  return new Date(utc).toISOString();
}

/** ISO instant → "2027-02-15T23:59" in `timeZone`, for a datetime-local input. */
export function instantToLocalInput(iso: string | null, timeZone: string): string {
  if (!iso) return '';
  const local = new Date(Date.parse(iso) + zoneOffset(Date.parse(iso), timeZone));
  return local.toISOString().slice(0, 16);
}

/** A readable date and time in the program's zone, in the viewer's language. */
export function formatInstant(iso: string, timeZone: string, locale: string): string {
  if (locale === 'ps') return pashto(new Date(iso), timeZone, true);
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(new Date(iso));
}

/** A YYYY-MM-DD calendar date in the viewer's language (no time zone shift). */
export function formatDate(date: string, locale: string): string {
  if (locale === 'ps') return pashto(new Date(`${date}T00:00:00Z`), 'UTC', false);
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(`${date}T00:00:00Z`));
}

/**
 * Pashto dates as "۹ مرغومی ۱۴۰۵، ۱۶:۰۹". ICU's Pashto pattern puts the era first
 * ("AP ۱۴۰۵ مرغومی ۹"), which reads oddly, so the parts are put together here.
 */
function pashto(d: Date, timeZone: string, withTime: boolean): string {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('ps', {
    timeZone, day: 'numeric', month: 'long', year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } : {}),
  }).formatToParts(d).map((p) => [p.type, p.value]));
  const day = `${parts.day} ${parts.month} ${parts.year}`;
  return withTime ? `${day}، ${parts.hour}:${parts.minute}` : day;
}

/** The zone's name in the viewer's language, e.g. "Afghanistan Time". Falls back to the IANA id. */
export function zoneName(timeZone: string, locale: string): string {
  try {
    const part = new Intl.DateTimeFormat(locale, { timeZone, timeZoneName: 'longGeneric' })
      .formatToParts(new Date()).find((p) => p.type === 'timeZoneName');
    return part?.value ?? timeZone;
  } catch {
    return timeZone;
  }
}
