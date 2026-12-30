'use client';

import { usePathname } from 'next/navigation';
import { LOCALE_NAMES, routing } from '@/i18n/routing';

/** Plain links: works before JavaScript loads, and swaps only the locale segment. */
export function LanguageSwitcher({ current, label }: { current: string; label: string }) {
  const pathname = usePathname() ?? `/${current}`;
  const rest = pathname.split('/').slice(2).join('/');
  return (
    <nav aria-label={label} className="flex gap-3 text-sm">
      {routing.locales.map((locale) => (
        <a
          key={locale}
          href={`/${locale}${rest ? `/${rest}` : ''}`}
          hrefLang={locale}
          lang={locale}
          aria-current={locale === current ? 'true' : undefined}
          className={locale === current ? 'font-semibold text-slate-900 underline' : 'text-slate-600 hover:text-slate-900'}
        >
          {LOCALE_NAMES[locale]}
        </a>
      ))}
    </nav>
  );
}
