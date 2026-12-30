import { redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import { isLocale } from '@/i18n/routing';

/** Public: type a code from a certificate to check it. Works without signing in or JavaScript. */
export default async function VerifyFormPage({ params, searchParams }: PageProps<'/[locale]/verify'>) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations('Verify');
  const { code } = await searchParams;
  if (typeof code === 'string' && code.trim()) redirect(`/${locale}/verify/${encodeURIComponent(code.trim())}`);
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-bold">{t('title')}</h1>
      <p className="text-slate-700">{t('intro')}</p>
      <form method="get" className="flex flex-wrap items-end gap-3">
        <label className="block text-sm font-medium">{t('codeLabel')}
          <input name="code" required maxLength={20} dir="ltr" autoCapitalize="characters" autoComplete="off" placeholder="XXXX-XXXX-XXXX"
            className="mt-1 w-56 rounded-md border border-slate-300 px-3 py-2 font-mono uppercase" />
        </label>
        <button className="rounded-md bg-blue-700 px-4 py-2 font-semibold text-white hover:bg-blue-800">{t('check')}</button>
      </form>
    </section>
  );
}
