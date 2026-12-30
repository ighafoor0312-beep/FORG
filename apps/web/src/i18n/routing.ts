import { defineRouting } from 'next-intl/routing';

/**
 * Pilot locales. Dari (fa-AF) and Pashto (ps) are drafts awaiting review by
 * native speakers; FOROZ still has to confirm the final list.
 */
export const routing = defineRouting({
  locales: ['en', 'fa-AF', 'ps'],
  defaultLocale: 'en',
  localePrefix: 'always',
});

export type Locale = (typeof routing.locales)[number];

export const RTL_LOCALES: ReadonlySet<string> = new Set(['fa-AF', 'ps']);
export const dirFor = (locale: string) => (RTL_LOCALES.has(locale) ? 'rtl' : 'ltr');
export const isLocale = (value: string): value is Locale => (routing.locales as readonly string[]).includes(value);

/** Each language's name in its own script, for the language switcher. */
export const LOCALE_NAMES: Record<Locale, string> = { en: 'English', 'fa-AF': 'دری', ps: 'پښتو' };
