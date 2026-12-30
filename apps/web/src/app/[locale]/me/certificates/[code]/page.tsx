import { notFound, redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import type { MyProgramsView } from '@foroz/contracts';
import { PrintButton } from '@/components/print-button';
import { isLocale } from '@/i18n/routing';
import { api } from '@/lib/api';
import { siteOrigin } from '@/lib/origin';
import { formatDate } from '@/lib/time';
import { setShowName } from './actions';

/**
 * The holder's certificate, laid out to print on one page (or save as a PDF from
 * the print dialog), in the language they view it in. The browser shapes Dari and
 * Pashto text and lays it out right to left.
 */
export default async function CertificatePage({ params, searchParams }: PageProps<'/[locale]/me/certificates/[code]'>) {
  const { locale, code } = await params;
  if (!isLocale(locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations('Certificate');
  const query = await searchParams;
  const res = await api<MyProgramsView>('/me/programs');
  if (res.status === 401) redirect(`/${locale}/sign-in?next=${encodeURIComponent(`/me/certificates/${code}`)}`);
  const item = res.data?.items.find((i) => i.certificate?.code === code);
  if (!item?.certificate) notFound();
  const c = item.certificate;
  const verifyUrl = `${await siteOrigin()}/${locale}/verify/${c.code}`;

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
        <a href={`/${locale}/me`} className="text-sm text-blue-700 underline">{t('back')}</a>
        {!c.revoked && <PrintButton label={t('print')} />}
      </div>
      {c.revoked && <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-red-800 print:hidden">{t('revokedNotice')}</p>}

      <article className={`relative rounded-lg border-4 border-double border-slate-400 bg-white px-8 py-12 text-center shadow-sm print:border-slate-600 print:shadow-none ${c.revoked ? 'opacity-60' : ''}`}>
        <p className="text-sm font-semibold uppercase tracking-widest text-slate-600"><bdi>{c.organizationName}</bdi></p>
        <h1 className="mt-6 text-3xl font-bold">{t('heading')}</h1>
        <p className="mt-6 text-slate-700">{t('certifies')}</p>
        <p className="mt-2 text-2xl font-semibold"><bdi>{c.holderName || t('nameErased')}</bdi></p>
        <p className="mt-4 text-slate-700">{t('completed')}</p>
        <p className="mt-2 text-xl font-semibold"><bdi>{c.programName}</bdi></p>
        <p className="mt-6 text-slate-700">{t('on', { date: formatDate(c.completedOn, locale) })}</p>
        {c.signerName && (
          <div className="mx-auto mt-10 w-64 border-t border-slate-500 pt-2">
            <p className="font-semibold"><bdi>{c.signerName}</bdi></p>
            {c.signerTitle && <p className="text-sm text-slate-700"><bdi>{c.signerTitle}</bdi></p>}
          </div>
        )}
        <div className="mt-10 border-t border-slate-200 pt-4 text-sm text-slate-600">
          <p>{t('code')} <span dir="ltr" className="font-mono font-semibold text-slate-900">{c.code}</span></p>
          <p className="mt-1">{t('checkAt')} <span dir="ltr" className="break-all">{verifyUrl}</span></p>
        </div>
        {c.revoked && <p className="absolute inset-x-0 top-1/2 -rotate-12 text-5xl font-bold text-red-700/60">{t('revokedStamp')}</p>}
      </article>

      {!c.revoked && (
        <form action={setShowName} className="space-y-2 rounded-lg border border-slate-200 bg-white p-5 print:hidden">
          <h2 className="font-semibold">{t('privacyTitle')}</h2>
          <p className="text-sm text-slate-700">{c.showName ? t('nameShown') : t('nameHidden')}</p>
          {query.privacy === 'saved' && <p role="status" className="text-sm text-green-800">{t('privacySaved')}</p>}
          {query.privacy === 'failed' && <p role="alert" className="text-sm text-red-800">{t('privacyFailed')}</p>}
          <input type="hidden" name="locale" value={locale} />
          <input type="hidden" name="org" value={item.organization.slug} />
          <input type="hidden" name="programId" value={item.program.id} />
          <input type="hidden" name="code" value={c.code} />
          <input type="hidden" name="showName" value={String(!c.showName)} />
          <button className="rounded-md border border-slate-300 bg-white px-4 py-2 hover:bg-slate-100">{c.showName ? t('hideName') : t('showName')}</button>
        </form>
      )}
    </section>
  );
}
