import type { Metadata } from 'next';
import { cookies } from 'next/headers';
import { notFound } from 'next/navigation';
import { getMessages, getTranslations, setRequestLocale } from 'next-intl/server';
import { dirFor, isLocale, routing } from '@/i18n/routing';
import { SESSION_COOKIE } from '@/lib/session-cookie';
import { LanguageSwitcher } from '@/components/language-switcher';
import { ErrorMessagesProvider, type ErrorMessages } from '@/components/error-messages';
import { signOut } from './sign-in/actions';
import '../globals.css';

export const metadata: Metadata = { title: 'FOROZ', robots: { index: false } };

export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export default async function LocaleLayout({ children, params }: LayoutProps<'/[locale]'>) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations('App');
  const signedIn = Boolean((await cookies()).get(SESSION_COOKIE)?.value);
  // Client components get only the text they need: the error page's.
  const { Errors } = await getMessages();

  return (
    <html lang={locale} dir={dirFor(locale)}>
      <body className="min-h-dvh bg-slate-50 text-slate-900 antialiased">
        <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:start-2 focus:top-2 focus:bg-white focus:p-2">
          {t('skip')}
        </a>
        <header className="border-b border-slate-200 bg-white print:hidden">
          <div className="mx-auto flex max-w-3xl flex-wrap items-center justify-between gap-3 px-4 py-3">
            <a href={`/${locale}`} className="text-lg font-bold tracking-tight">
              {t('name')}
            </a>
            <div className="flex flex-wrap items-center gap-4">
              <LanguageSwitcher current={locale} label={t('language')} />
              {signedIn && <a href={`/${locale}/me`} className="text-sm font-medium text-blue-700 underline">{t('myPrograms')}</a>}
              {signedIn && (
                <form action={signOut}>
                  <input type="hidden" name="locale" value={locale} />
                  <button className="rounded-md border border-slate-300 px-3 py-1 text-sm hover:bg-slate-100">
                    {t('signOut')}
                  </button>
                </form>
              )}
            </div>
          </div>
        </header>
        <main id="main" className="mx-auto max-w-3xl px-4 py-8">
          <ErrorMessagesProvider messages={Errors as ErrorMessages}>{children}</ErrorMessagesProvider>
        </main>
      </body>
    </html>
  );
}
