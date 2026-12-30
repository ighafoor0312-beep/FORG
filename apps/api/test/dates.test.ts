import { describe, expect, it } from 'vitest';
import { formatCalendarDate, formatInstantLong } from '../src/mail/dates.js';

describe('email dates', () => {
  const when = new Date('2027-01-05T12:00:00Z'); // 16:30 in Kabul

  it('writes Pashto dates day first, without an era', () => {
    expect(formatInstantLong(when, 'Asia/Kabul', 'ps')).toMatch(/^۱۵ \S+ ۱۴۰۵، ۱۶:۳۰ \(/);
    expect(formatCalendarDate('2027-01-05', 'ps')).toMatch(/^۱۵ \S+ ۱۴۰۵$/);
    expect(formatInstantLong(when, 'Asia/Kabul', 'ps')).not.toMatch(/AP/);
  });

  it('uses the local calendar and digits in Dari, and names the zone', () => {
    expect(formatInstantLong(when, 'Asia/Kabul', 'fa-AF')).toMatch(/۱۴۰۵/);
    expect(formatInstantLong(when, 'Asia/Kabul', 'en')).toBe('January 5, 2027 at 4:30 PM (Afghanistan Time)');
  });
});
