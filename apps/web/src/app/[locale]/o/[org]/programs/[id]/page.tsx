import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import type { FormView, ProgramStatus, ProgramView } from '@foroz/contracts';
import { isLocale } from '@/i18n/routing';
import { api } from '@/lib/api';
import { formatDate, zoneName } from '@/lib/time';
import { changeProgramStatus, type ProgramError } from '../actions';
import { ProgramForm } from '../program-form';
import { ERROR_KEYS, StatusBadge, formLabels, formValues, timeZoneOptions, windowText } from '../shared';

/** Status buttons shown for each status, matching the API's allowed transitions. */
const NEXT: Record<ProgramStatus, { to: ProgramStatus; label: 'publish' | 'unpublish' | 'archive' | 'restore'; hint?: 'publishHint' | 'archiveHint' }[]> = {
  draft: [{ to: 'published', label: 'publish', hint: 'publishHint' }, { to: 'archived', label: 'archive', hint: 'archiveHint' }],
  published: [{ to: 'draft', label: 'unpublish' }, { to: 'archived', label: 'archive', hint: 'archiveHint' }],
  archived: [{ to: 'draft', label: 'restore' }],
};

export default async function ProgramPage({ params, searchParams }: PageProps<'/[locale]/o/[org]/programs/[id]'>) {
  const { locale, org, id } = await params;
  if (!isLocale(locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations('Programs');
  const query = await searchParams;
  const error = ERROR_KEYS.find((k) => k === query.error) as ProgramError | undefined;

  const base = `/o/${encodeURIComponent(org)}/programs/${encodeURIComponent(id)}`;
  const [res, form] = await Promise.all([api<ProgramView>(base), api<FormView>(`${base}/form`)]);
  if (res.status === 401) redirect(`/${locale}/sign-in`);
  if (res.status !== 200 || !res.data) notFound();
  const p = res.data;
  const editable = p.canEdit && p.status !== 'archived';
  const { zones, names } = timeZoneOptions(locale, p.timezone);

  const details: [string, string][] = [
    [t('window'), windowText(p, locale, t('notSet'))],
    [t('form.timezone'), `${zoneName(p.timezone, locale)} (${p.timezone})`],
    [t('form.startsOn'), p.startsOn ? formatDate(p.startsOn, locale) : t('notSet')],
    [t('form.endsOn'), p.endsOn ? formatDate(p.endsOn, locale) : t('notSet')],
    [t('capacity'), p.capacity != null ? String(p.capacity) : t('unlimited')],
  ];

  return (
    <section className="space-y-6">
      <Link href={`/${locale}/o/${org}/programs`} className="text-sm text-blue-700 underline">{t('backToList')}</Link>
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-bold"><bdi>{p.name}</bdi></h1>
        <StatusBadge status={p.status} label={t(`statuses.${p.status}`)} />
        {p.applicationsOpen && <span className="text-sm text-green-800">{t('openNow')}</span>}
      </div>

      {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">{t(`errors.${error}`)}</p>}

      <div className="grid gap-6 lg:grid-cols-[1fr_16rem]">
        <div className="rounded-lg border border-slate-200 bg-white p-6">
          {editable ? (
            <>
              <h2 className="mb-4 text-lg font-semibold">{t('form.editTitle')}</h2>
              <ProgramForm locale={locale} org={org} id={p.id} values={formValues(p)} timeZones={zones} timeZoneNames={names}
                labels={await formLabels('edit')} />
            </>
          ) : (
            <>
              <p className="mb-4 text-sm text-slate-600">{p.canEdit ? t('actions.archivedReadOnly') : t('actions.readOnly')}</p>
              {p.description && <p dir="auto" className="mb-4 whitespace-pre-line">{p.description}</p>}
              <dl className="divide-y divide-slate-100 text-sm">
                {details.map(([k, v]) => (
                  <div key={k} className="grid grid-cols-3 gap-4 py-2">
                    <dt className="text-slate-600">{k}</dt>
                    <dd className="col-span-2">{v}</dd>
                  </div>
                ))}
              </dl>
            </>
          )}
        </div>

        <div className="space-y-6">
        <Link href={`/${locale}/o/${org}/programs/${p.id}/applications`}
            className="block rounded-lg border border-slate-200 bg-white p-5 hover:border-blue-300 hover:bg-blue-50">
            <span className="block font-semibold text-blue-800">{t('applicationsCard')}</span>
            <span className="mt-2 block text-sm text-blue-700 underline">{t('applicationsView')}</span>
          </Link>
        <Link href={`/${locale}/o/${org}/programs/${p.id}/cohorts`}
          className="block rounded-lg border border-slate-200 bg-white p-5 hover:border-blue-300 hover:bg-blue-50">
          <span className="block font-semibold text-blue-800">{t('cohortsCard')}</span>
          <span className="mt-1 block text-sm text-slate-600">{t('cohortsCardIntro')}</span>
        </Link>
        <Link href={`/${locale}/o/${org}/programs/${p.id}/courses`}
          className="block rounded-lg border border-slate-200 bg-white p-5 hover:border-blue-300 hover:bg-blue-50">
          <span className="block font-semibold text-blue-800">{t('coursesCard')}</span>
          <span className="mt-1 block text-sm text-slate-600">{t('coursesCardIntro')}</span>
        </Link>
        <Link href={`/${locale}/o/${org}/programs/${p.id}/report`}
          className="block rounded-lg border border-slate-200 bg-white p-5 hover:border-blue-300 hover:bg-blue-50">
          <span className="block font-semibold text-blue-800">{t('reportCard')}</span>
          <span className="mt-1 block text-sm text-slate-600">{t('reportCardIntro')}</span>
        </Link>
        <Link href={`/${locale}/o/${org}/programs/${p.id}/completion`}
          className="block rounded-lg border border-slate-200 bg-white p-5 hover:border-blue-300 hover:bg-blue-50">
          <span className="block font-semibold text-blue-800">{t('completionCard')}</span>
          <span className="mt-1 block text-sm text-slate-600">{t('completionCardIntro')}</span>
        </Link>
        <Link href={`/${locale}/o/${org}/programs/${p.id}/review`}
          className="block rounded-lg border border-slate-200 bg-white p-5 hover:border-blue-300 hover:bg-blue-50">
          <span className="block font-semibold text-blue-800">{t('reviewCard')}</span>
          <span className="mt-1 block text-sm text-slate-600">{t('reviewCardIntro')}</span>
        </Link>
        <Link href={`/${locale}/o/${org}/programs/${p.id}/form`}
          className="block rounded-lg border border-slate-200 bg-white p-5 hover:border-blue-300 hover:bg-blue-50">
          <span className="block font-semibold text-blue-800">{t('formCard')}</span>
          <span className="mt-1 block text-sm text-slate-600">{t('formCount', { count: form.data?.questions.length ?? 0 })}</span>
          <span className="mt-2 block text-sm text-blue-700 underline">{form.data?.canEdit ? t('formEdit') : t('formView')}</span>
        </Link>
        <aside className="space-y-4 rounded-lg border border-slate-200 bg-white p-6">
          <h2 className="text-lg font-semibold">{t('actions.title')}</h2>
          {p.canEdit && NEXT[p.status].map((n) => (
            <form key={n.to} action={changeProgramStatus} className="space-y-1">
              <input type="hidden" name="locale" value={locale} />
              <input type="hidden" name="org" value={org} />
              <input type="hidden" name="id" value={p.id} />
              <input type="hidden" name="status" value={n.to} />
              <button className={n.to === 'published'
                ? 'w-full rounded-md bg-green-700 px-4 py-2 font-semibold text-white hover:bg-green-800'
                : 'w-full rounded-md border border-slate-300 px-4 py-2 hover:bg-slate-100'}>
                {t(`actions.${n.label}`)}
              </button>
              {n.hint && <p className="text-xs text-slate-600">{t(`actions.${n.hint}`)}</p>}
            </form>
          ))}
          {p.status === 'published' && (
            <Link href={`/${locale}/p/${org}/${p.id}`} className="block text-sm text-blue-700 underline">{t('actions.publicPage')}</Link>
          )}
        </aside>
        </div>
      </div>
    </section>
  );
}
