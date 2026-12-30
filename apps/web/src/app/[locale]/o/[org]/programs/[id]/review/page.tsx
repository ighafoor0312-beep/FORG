import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import type { ProgramView, ReviewSettingsView } from '@foroz/contracts';
import { isLocale } from '@/i18n/routing';
import { api } from '@/lib/api';
import { SettingsForm } from './settings-form';

export default async function ReviewSettingsPage({ params }: PageProps<'/[locale]/o/[org]/programs/[id]/review'>) {
  const { locale, org, id } = await params;
  if (!isLocale(locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations('ReviewSettings');

  const base = `/o/${encodeURIComponent(org)}/programs/${encodeURIComponent(id)}`;
  const [program, settings] = await Promise.all([api<ProgramView>(base), api<ReviewSettingsView>(`${base}/review-settings`)]);
  if (program.status === 401 || settings.status === 401) redirect(`/${locale}/sign-in`);
  if (program.status !== 200 || !program.data || settings.status !== 200 || !settings.data) notFound();
  const s = settings.data;

  return (
    <section className="space-y-6">
      <Link href={`/${locale}${base}`} className="text-sm text-blue-700 underline"><bdi>{program.data.name}</bdi></Link>
      <div>
        <h1 className="text-2xl font-bold">{t('title')}</h1>
        <p className="mt-1 text-slate-600">{t('intro')}</p>
      </div>
      {s.canEdit ? (
        <SettingsForm org={org} programId={id} initial={s} labels={{
          criteria: t('criteria'), criteriaIntro: t('criteriaIntro'), lockedNote: t('lockedNote'),
          name: t('name'), maxScore: t('maxScore'), remove: t('remove'), add: t('add'), none: t('none'),
          blind: t('blind'), blindHint: t('blindHint'), save: t('save'), saving: t('saving'), saved: t('saved'),
          errors: { invalid: t('errors.invalid'), locked: t('errors.locked'), forbidden: t('errors.forbidden'), unavailable: t('errors.unavailable') },
        }} />
      ) : (
        <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-5">
          <ul className="list-inside list-disc">
            {s.criteria.map((c) => <li key={c.id}>{t('readOnlyCriterion', { name: c.name, max: c.maxScore })}</li>)}
          </ul>
          <p className="text-sm text-slate-600">{s.blind ? t('blindOn') : t('blindOff')}</p>
        </div>
      )}
    </section>
  );
}
