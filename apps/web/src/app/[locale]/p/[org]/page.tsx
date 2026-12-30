import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import type { PublicProgramView } from '@foroz/contracts';
import { isLocale } from '@/i18n/routing';
import { api } from '@/lib/api';
import { StateBadge, programDates, windowState } from '../public-program';

export default async function PublicProgramsPage({ params }: PageProps<'/[locale]/p/[org]'>) {
  const { locale, org } = await params;
  if (!isLocale(locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations('PublicProgram');

  const res = await api<{ organization: { name: string }; items: PublicProgramView[] }>(`/public/o/${encodeURIComponent(org)}/programs`);
  if (res.status !== 200 || !res.data) notFound();
  const { organization, items } = res.data;

  return (
    <section className="space-y-6">
      <h1 className="text-2xl font-bold">{t('programsAt', { org: organization.name })}</h1>
      {items.length === 0 ? (
        <p className="rounded-lg border border-slate-200 bg-white p-6 text-slate-600">{t('none')}</p>
      ) : (
        <ul className="space-y-4">
          {await Promise.all(items.map(async (p) => {
            const state = await windowState(p, locale);
            const dates = await programDates(p, locale);
            return (
              <li key={p.id}>
                <a href={`/${locale}/p/${org}/${p.id}`} className="block rounded-lg border border-slate-200 bg-white p-5 hover:border-blue-300">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="text-lg font-semibold text-blue-800"><bdi>{p.name}</bdi></h2>
                    <StateBadge tone={state.tone} label={state.label} />
                  </div>
                  {state.line && <p className="mt-2 text-slate-700">{state.line}</p>}
                  {dates && <p className="mt-1 text-sm text-slate-600">{dates}</p>}
                </a>
              </li>
            );
          }))}
        </ul>
      )}
    </section>
  );
}
