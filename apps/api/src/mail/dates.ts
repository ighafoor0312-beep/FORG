/**
 * Dates in emails, in the reader's language. Pashto is put together from parts:
 * ICU's Pashto pattern puts the era first ("AP ۱۴۰۵ مرغومی ۹"), which reads oddly.
 */
function pashto(d: Date, timeZone: string, withTime: boolean): string {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('ps', {
    timeZone, day: 'numeric', month: 'long', year: 'numeric',
    ...(withTime ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } : {}),
  }).formatToParts(d).map((p) => [p.type, p.value]));
  const day = `${parts.day} ${parts.month} ${parts.year}`;
  return withTime ? `${day}، ${parts.hour}:${parts.minute}` : day;
}

/** An instant in the program's zone, with the zone's name: "15 February 2027, 23:59 (Afghanistan Time)". */
export function formatInstantLong(when: Date, timeZone: string, locale: string): string {
  // dateStyle cannot be combined with timeZoneName, so the zone's name is looked up on its own.
  const zone = new Intl.DateTimeFormat(locale, { timeZone, timeZoneName: 'long' })
    .formatToParts(when).find((p) => p.type === 'timeZoneName')?.value ?? timeZone;
  const text = locale === 'ps' ? pashto(when, timeZone, true)
    : new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeStyle: 'short', timeZone }).format(when);
  return `${text} (${zone})`;
}

/** A calendar date (YYYY-MM-DD), formatted at noon UTC so no zone moves it to another day. */
export function formatCalendarDate(date: string, locale: string): string {
  const d = new Date(`${date}T12:00:00Z`);
  return locale === 'ps' ? pashto(d, 'UTC', false) : new Intl.DateTimeFormat(locale, { dateStyle: 'long', timeZone: 'UTC' }).format(d);
}
