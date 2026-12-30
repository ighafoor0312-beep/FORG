import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import type { ApplicationSummary, ProgramView, SelectionSummary } from '@foroz/contracts';
import { ReleaseForm } from './release-form';
import { isLocale } from '@/i18n/routing';
import { api } from '@/lib/api';
import { formatInstant } from '@/lib/time';

export default async function ApplicationsPage({ params }: PageProps<'/[locale]/o/[org]/programs/[id]/applications'>) {
  const { locale, org, id } = await params;
  if (!isLocale(locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations('Applications');

  const base = `/o/${encodeURIComponent(org)}/programs/${encodeURIComponent(id)}`;
  const [program, list, selection] = await Promise.all([
    api<ProgramView>(base),
    api<{ items: ApplicationSummary[]; drafts: number }>(`${base}/applications`),
    api<SelectionSummary>(`${base}/selection`),
  ]);
  if (program.status === 401 || list.status === 401) redirect(`/${locale}/sign-in`);
  if (program.status !== 200 || !program.data) notFound();
  const p = program.data;

  return (
    <section className="space-y-6">
      <Link href={`/${locale}${base}`} className="text-sm text-blue-700 underline"><bdi>{p.name}</bdi></Link>
      <h1 className="text-2xl font-bold">{t('title')}</h1>
      {list.status === 403 || !list.data ? (
        <p className="rounded-lg border border-slate-200 bg-white p-5">{t('forbidden')}</p>
      ) : (
        <>
          <p className="text-slate-600">
            {t('counts', { submitted: list.data.items.filter((i) => i.status === 'submitted').length, drafts: list.data.drafts })}
          </p>
          {selection.status === 200 && selection.data && (() => {
            const s = selection.data;
            const toSend = s.unreleased.selected + s.unreleased.waitlisted + s.unreleased.rejected;
            return (
              <section aria-labelledby="selection" className="space-y-3 rounded-lg border border-slate-200 bg-white p-5">
                <h2 id="selection" className="text-lg font-semibold">{t('selection')}</h2>
                <p>
                  {s.capacity === null
                    ? t('placesUnlimited', { taken: s.placesTaken })
                    : t('places', { taken: s.placesTaken, capacity: s.capacity })}
                  {' · '}{t('placesDetail', { accepted: s.accepted, pending: s.pendingOffers, waitlisted: s.waitlisted })}
                </p>
                {toSend > 0 ? (
                  <ReleaseForm org={org} programId={id} locale={locale} labels={{
                    title: t('release'),
                    willSend: t('willSend', { selected: s.unreleased.selected, waitlisted: s.unreleased.waitlisted, rejected: s.unreleased.rejected }),
                    offerDays: t('offerDays'), confirm: t('confirmRelease', { count: toSend }),
                    release: t('releaseButton', { count: toSend }), releasing: t('releasing'), done: t('released'),
                    errors: {
                      over_capacity: t('errors.over_capacity', { selected: '{selected}', left: '{left}' }),
                      nothing: t('errors.nothing'), forbidden: t('forbidden'), unavailable: t('errors.unavailable'),
                    },
                  }} />
                ) : <p className="text-sm text-slate-600">{t('nothingToRelease')}</p>}
              </section>
            );
          })()}
          {list.data.items.length === 0 ? (
            <p className="rounded-lg border border-dashed border-slate-300 bg-white p-6 text-slate-600">{t('none')}</p>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
              <table className="w-full text-start text-sm">
                <thead className="bg-slate-50 text-slate-600">
                  <tr>
                    <th scope="col" className="px-4 py-2 text-start font-medium">{t('name')}</th>
                    <th scope="col" className="px-4 py-2 text-start font-medium">{t('email')}</th>
                    <th scope="col" className="px-4 py-2 text-start font-medium">{t('phone')}</th>
                    <th scope="col" className="px-4 py-2 text-start font-medium">{t('submitted')}</th>
                    <th scope="col" className="px-4 py-2 text-start font-medium">{t('reviews')}</th>
                    <th scope="col" className="px-4 py-2 text-start font-medium">{t('score')}</th>
                    <th scope="col" className="px-4 py-2 text-start font-medium">{t('decision')}</th>
                  </tr>
                </thead>
                <tbody>
                  {list.data.items.map((a) => (
                    <tr key={a.id} className="border-t border-slate-100">
                      <td className="px-4 py-2">
                        <Link href={`/${locale}/o/${org}/applications/${a.id}`} className="font-medium text-blue-800 hover:underline"><bdi>{a.fullName}</bdi></Link>
                        <span className="block whitespace-nowrap text-xs text-slate-500">{a.label}</span>
                      </td>
                      <td className="px-4 py-2"><bdi dir="ltr">{a.email}</bdi></td>
                      <td className="whitespace-nowrap px-4 py-2"><bdi dir="ltr">{a.phone}</bdi></td>
                      <td className="px-4 py-2">{a.submittedAt ? formatInstant(a.submittedAt, p.timezone, locale) : ''}</td>
                      <td className="px-4 py-2">{t('reviewCount', { done: a.reviewsDone, assigned: a.reviewsAssigned })}</td>
                      <td className="px-4 py-2">{a.averageTotal ?? '–'}</td>
                      <td className="px-4 py-2">
                        {a.decision ? (
                          <>
                            {t(`outcomes.${a.decision.outcome}`)}
                            <span className="block text-xs text-slate-500">
                              {!a.decision.released ? t('notSent') : a.offerStatus ? t(`offer.${a.offerStatus}`) : t('sent')}
                            </span>
                          </>
                        ) : '–'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </section>
  );
}
