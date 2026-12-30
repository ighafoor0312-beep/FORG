import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import type { PublicProgramView } from '@foroz/contracts';
import { isLocale } from '@/i18n/routing';
import { api } from '@/lib/api';
import { StateBadge, programDates, windowState, zoneNote } from '../../public-program';

export default async function PublicProgramPage({ params }: PageProps<'/[locale]/p/[org]/[id]'>) {
  const { locale, org, id } = await params;
  if (!isLocale(locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations('PublicProgram');

  const res = await api<{ organization: { name: string }; program: PublicProgramView }>(
    `/public/o/${encodeURIComponent(org)}/programs/${encodeURIComponent(id)}`,
  );
  if (res.status !== 200 || !res.data) notFound();
  const { organization, program: p } = res.data;
  const state = await windowState(p, locale);
  const dates = await programDates(p, locale);

  return (
    <article className="space-y-6">
      <a href={`/${locale}/p/${org}`} className="text-sm text-blue-700 underline">{t('allPrograms')}</a>
      <div className="space-y-2">
        <p className="text-sm text-slate-600"><bdi>{organization.name}</bdi></p>
        <h1 className="text-2xl font-bold"><bdi>{p.name}</bdi></h1>
        <StateBadge tone={state.tone} label={state.label} />
      </div>

      <div className="space-y-2 rounded-lg border border-slate-200 bg-white p-5">
        {state.line && <p className="font-medium">{state.line}</p>}
        <p className="text-sm text-slate-600">{await zoneNote(p, locale)}</p>
        {dates && <p><span className="text-slate-600">{t('dates')}: </span>{dates}</p>}
        {p.capacity != null && <p>{t('places', { count: p.capacity })}</p>}
      </div>

      {/* Staff may write in any language: let the text set its own direction. */}
      {p.description && <p dir="auto" className="whitespace-pre-line text-slate-800">{p.description}</p>}

      {p.applicationsOpen && (
        <a href={`/${locale}/p/${org}/${p.id}/apply`}
          className="inline-block rounded-md bg-blue-700 px-5 py-3 font-semibold text-white hover:bg-blue-800">{t('apply')}</a>
      )}
    </article>
  );
}
