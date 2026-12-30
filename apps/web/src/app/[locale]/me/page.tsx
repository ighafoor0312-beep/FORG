import { notFound, redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import type { MyProgramItem, MyProgramsView, MySessionView } from '@foroz/contracts';
import { isLocale } from '@/i18n/routing';
import { api } from '@/lib/api';
import { formatDate, formatInstant, zoneName } from '@/lib/time';

/**
 * The participant portal: every program the person applied to or takes part in,
 * in any organization. Next sessions with their links come first, since that is
 * what people open this page for.
 */
export default async function MyProgramsPage({ params }: PageProps<'/[locale]/me'>) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations('Portal');
  const res = await api<MyProgramsView>('/me/programs');
  if (res.status === 401) redirect(`/${locale}/sign-in?next=${encodeURIComponent('/me')}`);
  if (res.status !== 200 || !res.data) notFound();
  const { items } = res.data;
  const now = Date.now();

  const sessionRow = (s: MySessionView, tz: string, past = false) => {
    const live = !past && s.status === 'scheduled' && Date.parse(s.startsAt) <= now;
    const isLink = /^https?:\/\//i.test(s.location);
    return (
      <li key={s.id} className="px-4 py-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <span className={`font-medium ${s.status === 'cancelled' ? 'text-slate-500 line-through' : ''}`}><bdi>{s.title}</bdi></span>
          {s.status === 'cancelled' ? <span className="text-sm font-medium text-red-800">{t('cancelled')}</span>
            : live ? <span className="rounded-full bg-green-100 px-2 py-0.5 text-sm font-medium text-green-900">{t('now')}</span>
            : past ? <span className="text-sm text-slate-600">{s.attendance ? t(`attendance.${s.attendance}`) : t('notTaken')}</span> : null}
        </div>
        <p className="text-sm text-slate-700">{formatInstant(s.startsAt, tz, locale)} · {t('minutes', { count: s.durationMinutes })}</p>
        {!past && s.status === 'scheduled' && s.location && (
          isLink
            ? <a href={s.location} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block text-sm font-semibold text-blue-700 underline">{t('join')}</a>
            : <p className="text-sm text-slate-700"><bdi>{s.location}</bdi></p>
        )}
        {!past && s.notes && <p dir="auto" className="mt-1 whitespace-pre-line text-sm text-slate-600">{s.notes}</p>}
      </li>
    );
  };

  const card = (item: MyProgramItem) => {
    const p = item.participation;
    const tz = item.program.timezone;
    const apply = `/${locale}/p/${item.organization.slug}/${item.program.id}/apply`;
    return (
      <article key={`${item.organization.slug}/${item.program.id}`} className="space-y-4 rounded-lg border border-slate-200 bg-white p-5">
        <header>
          <p className="text-sm text-slate-600"><bdi>{item.organization.name}</bdi></p>
          <h2 className="text-xl font-semibold"><bdi>{item.program.name}</bdi></h2>
          {p?.cohort && (
            <p className="text-sm text-slate-700">
              {t.rich('cohort', { name: p.cohort.name, b: (c) => <bdi className="font-medium">{c}</bdi> })}
              {(p.cohort.startsOn || p.cohort.endsOn) && <> · {p.cohort.startsOn ? formatDate(p.cohort.startsOn, locale) : '…'} – {p.cohort.endsOn ? formatDate(p.cohort.endsOn, locale) : '…'}</>}
            </p>
          )}
        </header>

        {item.offerExpiresAt && !p ? (
          <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-amber-900">
            <p className="font-medium">{t('offer', { when: `${formatInstant(item.offerExpiresAt, tz, locale)} (${zoneName(tz, locale)})` })}</p>
            <a href={apply} className="mt-1 inline-block font-semibold text-blue-800 underline">{t('answerOffer')}</a>
          </div>
        ) : !p ? (
          <p className="text-slate-700">{t(`application.${item.application.status}`)}{' '}
            <a href={apply} className="font-medium text-blue-700 underline">{item.application.status === 'draft' ? t('continue') : t('view')}</a>
          </p>
        ) : p.status !== 'active' ? (
          <div className="space-y-2">
            <p className="text-slate-700">{t(`enrollment.${p.status}`)}</p>
            {item.certificate && (item.certificate.revoked
              ? <p className="text-sm text-red-800">{t('certificateRevoked')}</p>
              : <a href={`/${locale}/me/certificates/${item.certificate.code}`}
                  className="inline-block rounded-md bg-green-700 px-4 py-2 font-semibold text-white hover:bg-green-800">{t('viewCertificate')}</a>)}
          </div>
        ) : (
          <>
            {!p.cohort && <p className="text-slate-700">{t('noCohort')}</p>}
            {p.cohort && (
              <div className="space-y-2">
                <h3 className="font-semibold">{t('upcoming')} <span className="text-sm font-normal text-slate-600">({zoneName(tz, locale)})</span></h3>
                {p.upcoming.length === 0 ? <p className="text-sm text-slate-600">{t('noUpcoming')}</p>
                  : <ul className="divide-y divide-slate-100 rounded-md border border-slate-200">{p.upcoming.map((s) => sessionRow(s, tz))}</ul>}
              </div>
            )}
            <dl className="grid gap-3 sm:grid-cols-2">
              <div className="rounded-md bg-slate-50 p-3">
                <dt className="text-sm text-slate-600">{t('attendanceLabel')}</dt>
                <dd className="font-semibold">{p.attendance.taken ? t('attended', { attended: p.attendance.attended, taken: p.attendance.taken }) : t('noAttendance')}</dd>
              </div>
              <div className="rounded-md bg-slate-50 p-3">
                <dt className="text-sm text-slate-600">{t('coursesLabel')}</dt>
                <dd className="font-semibold">
                  {p.courses.requiredTotal ? t('coursesDone', { done: p.courses.requiredDone, total: p.courses.requiredTotal }) : t('noCourses')}
                  {p.courses.waiting > 0 && <span className="block text-sm font-normal text-amber-900">{t('waiting', { count: p.courses.waiting })}</span>}
                </dd>
              </div>
            </dl>
            {p.recent.length > 0 && (
              <details className="rounded-md border border-slate-200">
                <summary className="cursor-pointer px-4 py-2 text-sm font-medium text-blue-800">{t('recent')}</summary>
                <ul className="divide-y divide-slate-100 border-t border-slate-200">{p.recent.map((s) => sessionRow(s, tz, true))}</ul>
              </details>
            )}
            <a href={`${apply}#courses`} className="inline-block font-medium text-blue-700 underline">{t('coursesLink')}</a>
          </>
        )}
      </article>
    );
  };

  return (
    <section className="space-y-6">
      <h1 className="text-2xl font-bold">{t('title')}</h1>
      {items.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 bg-white p-6 text-slate-600">{t('empty')}</p>
      ) : items.map(card)}
    </section>
  );
}
