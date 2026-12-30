import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import type { CertificateCheckView } from '@foroz/contracts';
import { isLocale } from '@/i18n/routing';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/time';

/** Public: the answer for one code. Shows the holder's name only if they chose to show it. */
export default async function VerifyPage({ params }: PageProps<'/[locale]/verify/[code]'>) {
  const { locale, code } = await params;
  if (!isLocale(locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations('Verify');
  // Show the code the standard way (7KQM-4WXR-PN2D), however it was typed.
  const raw = decodeURIComponent(code).toUpperCase().replace(/[^0-9A-Z]/g, '');
  const shown = raw.length === 12 ? `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8)}` : decodeURIComponent(code).toUpperCase().slice(0, 40);
  const res = await api<CertificateCheckView>(`/public/certificates/${encodeURIComponent(shown)}`, { busyOk: true });
  const again = <a href={`/${locale}/verify`} className="text-blue-700 underline">{t('another')}</a>;

  if (res.status === 429) {
    return <section className="space-y-4"><h1 className="text-2xl font-bold">{t('title')}</h1><p role="alert">{t('tooMany')}</p></section>;
  }
  if (res.status !== 200 || !res.data) {
    return (
      <section className="space-y-4">
        <h1 className="text-2xl font-bold">{t('title')}</h1>
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 p-5 text-red-900">
          <p className="font-semibold">{t('notFound', { code: shown })}</p>
          <p className="mt-1 text-sm">{t('notFoundHint')}</p>
        </div>
        {again}
      </section>
    );
  }
  const c = res.data;
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-bold">{t('title')}</h1>
      <div role="status" className={`space-y-3 rounded-lg border p-5 ${c.revoked ? 'border-red-200 bg-red-50' : 'border-green-200 bg-green-50'}`}>
        <p className={`text-lg font-semibold ${c.revoked ? 'text-red-900' : 'text-green-900'}`}>{c.revoked ? t('revoked') : t('valid')}</p>
        <dl className="grid gap-2 text-sm sm:grid-cols-[auto_1fr] sm:gap-x-6">
          <dt className="text-slate-600">{t('code')}</dt><dd dir="ltr" className="font-mono">{shown}</dd>
          <dt className="text-slate-600">{t('holder')}</dt><dd>{c.holderName ? <bdi className="font-medium">{c.holderName}</bdi> : <span className="text-slate-600">{t('holderHidden')}</span>}</dd>
          <dt className="text-slate-600">{t('program')}</dt><dd><bdi>{c.programName}</bdi></dd>
          <dt className="text-slate-600">{t('organization')}</dt><dd><bdi>{c.organizationName}</bdi></dd>
          <dt className="text-slate-600">{t('completedOn')}</dt><dd>{formatDate(c.completedOn, locale)}</dd>
        </dl>
        {c.revoked && <p className="text-sm text-red-900">{t('revokedHint')}</p>}
      </div>
      {again}
    </section>
  );
}
