import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import type { ConsentPurpose, ConsentTextView, Locale } from '@foroz/contracts';
import { isLocale } from '@/i18n/routing';
import { api } from '@/lib/api';
import { TextForm } from './text-form';

const PURPOSES: ConsentPurpose[] = ['application_processing', 'program_participation', 'impact_followup'];
const LOCALES: Locale[] = ['en', 'fa-AF', 'ps'];

export default async function ConsentTextsPage({ params }: PageProps<'/[locale]/o/[org]/consents'>) {
  const { locale, org } = await params;
  if (!isLocale(locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations('Consents');
  const res = await api<{ current: Record<ConsentPurpose, ConsentTextView>; canEdit: boolean }>(
    `/o/${encodeURIComponent(org)}/consent-texts`,
  );
  if (res.status === 401) redirect(`/${locale}/sign-in?next=${encodeURIComponent(`/o/${org}/consents`)}`);
  if (res.status !== 200 || !res.data) notFound();
  const { current, canEdit } = res.data;
  const languages = { en: 'English', 'fa-AF': 'دری', ps: 'پښتو' };

  return (
    <section className="space-y-6">
      <Link href={`/${locale}/o/${org}`} className="text-sm text-blue-700 underline">{t('back')}</Link>
      <div>
        <h1 className="text-2xl font-bold">{t('title')}</h1>
        <p className="mt-1 text-slate-600">{t('intro')}</p>
      </div>
      {PURPOSES.map((purpose) => (
        <section key={purpose} aria-labelledby={`h-${purpose}`} className="space-y-3 rounded-lg border border-slate-200 bg-white p-5">
          <div>
            <h2 id={`h-${purpose}`} className="text-lg font-semibold">{t(`purposes.${purpose}`)}</h2>
            <p className="text-sm text-slate-600">{t(`when.${purpose}`)} · {t('version', { version: current[purpose].version })}</p>
          </div>
          {canEdit ? (
            <TextForm org={org} locale={locale} purpose={purpose} initial={current[purpose].body} labels={{
              languages, publish: t('publish'), publishing: t('publishing'), published: t('published', { version: '{version}' }),
              unchanged: t('unchanged'), hint: t('hint'),
              errors: { invalid: t('errors.invalid'), forbidden: t('errors.forbidden'), unavailable: t('errors.unavailable') },
            }} />
          ) : (
            <dl className="space-y-3">
              {LOCALES.map((l) => (
                <div key={l}>
                  <dt className="text-sm font-medium text-slate-600">{languages[l]}</dt>
                  <dd lang={l} dir={l === 'en' ? 'ltr' : 'rtl'} className="whitespace-pre-line text-sm">{current[purpose].body[l]}</dd>
                </div>
              ))}
            </dl>
          )}
        </section>
      ))}
    </section>
  );
}
