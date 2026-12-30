'use client';

import { useTranslations } from 'next-intl';

/**
 * Shown when a page fails: most often the service is busy (many people at once near a
 * deadline). Nothing the person typed in a form is lost by trying again.
 */
export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations('Errors');
  return (
    <section role="alert" className="space-y-4 text-center">
      <h1 className="text-2xl font-bold">{t('title')}</h1>
      <p className="text-slate-700">{t('body')}</p>
      <button type="button" onClick={() => reset()} className="rounded-md bg-blue-700 px-4 py-2 font-semibold text-white hover:bg-blue-800">
        {t('retry')}
      </button>
    </section>
  );
}
