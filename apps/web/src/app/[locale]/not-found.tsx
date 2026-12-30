import { getLocale, getTranslations } from 'next-intl/server';

export default async function NotFound() {
  const [t, locale] = await Promise.all([getTranslations('NotFound'), getLocale()]);
  return (
    <section className="text-center">
      <h1 className="mb-4 text-2xl font-bold">{t('title')}</h1>
      <a href={`/${locale}`} className="text-blue-700 underline">{t('back')}</a>
    </section>
  );
}
