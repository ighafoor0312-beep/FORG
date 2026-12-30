import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import type { CohortSessionsView } from '@foroz/contracts';
import { isLocale } from '@/i18n/routing';
import { api } from '@/lib/api';
import { formatInstant, zoneName } from '@/lib/time';
import { createSession } from './actions';
import { SESSION_ERRORS, type SessionError } from './codes';
import { Hidden, SessionFields, attendanceSummary, buttonClass } from './shared';

/** A cohort's sessions, upcoming first, and a form to add one. */
export default async function CohortSessionsPage({ params, searchParams }: PageProps<'/[locale]/o/[org]/programs/[id]/cohorts/[cohortId]'>) {
  const { locale, org, id, cohortId } = await params;
  if (!isLocale(locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations('Sessions');
  const query = await searchParams;
  const error = SESSION_ERRORS.find((k) => k === query.error) as SessionError | undefined;

  const res = await api<CohortSessionsView>(`/o/${encodeURIComponent(org)}/cohorts/${encodeURIComponent(cohortId)}/class-sessions`);
  if (res.status === 401) redirect(`/${locale}/sign-in`);
  if (res.status !== 200 || !res.data || res.data.program.id !== id) notFound();
  const { cohort, program, items, canRecord } = res.data;
  const tz = program.timezone;
  const now = Date.now();
  const upcoming = items.filter((s) => Date.parse(s.startsAt) + s.durationMinutes * 60_000 >= now);
  const past = items.filter((s) => !upcoming.includes(s)).reverse();
  const base = `/${locale}/o/${org}/programs/${id}/cohorts/${cohortId}`;

  const list = (rows: typeof items, empty: string) => rows.length === 0 ? <p className="text-slate-600">{empty}</p> : (
    <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
      {rows.map((s) => (
        <li key={s.id}>
          <Link href={`${base}/sessions/${s.id}`} className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-3 hover:bg-blue-50">
            <span>
              <span className={`font-medium ${s.status === 'cancelled' ? 'text-slate-500 line-through' : 'text-blue-800'}`}><bdi>{s.title}</bdi></span>
              {s.status === 'cancelled' && <span className="ms-2 text-sm text-slate-600">{t('cancelledBadge')}</span>}
              <span className="block text-sm text-slate-600">{formatInstant(s.startsAt, tz, locale)} · {t('minutes', { count: s.durationMinutes })}</span>
            </span>
            <span className="text-sm text-slate-600">
              {attendanceSummary(s.attendance, (k, n) => t(`counts.${k}`, { count: n })) || (Date.parse(s.startsAt) <= now && s.status === 'scheduled' ? t('noAttendanceYet') : '')}
            </span>
          </Link>
        </li>
      ))}
    </ul>
  );

  return (
    <section className="space-y-6">
      <Link href={`/${locale}/o/${org}/programs/${id}/cohorts`} className="text-sm text-blue-700 underline"><bdi>{program.name}</bdi></Link>
      <div>
        <h1 className="text-2xl font-bold">{t('title', { cohort: cohort.name })}</h1>
        <p className="mt-1 text-slate-600">{t('timesIn', { zone: zoneName(tz, locale) })}</p>
        <Link href={`${base}/progress`} className="mt-2 inline-block font-medium text-blue-700 underline">{t('progressLink')}</Link>
      </div>
      {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">{t(`errors.${error}`)}</p>}

      <div className="space-y-2">
        <h2 className="text-lg font-semibold">{t('upcoming')}</h2>
        {list(upcoming, t('noUpcoming'))}
      </div>
      <div className="space-y-2">
        <h2 className="text-lg font-semibold">{t('past')}</h2>
        {list(past, t('noPast'))}
      </div>

      {canRecord && (
        <form action={createSession} className="space-y-3 rounded-lg border border-slate-200 bg-white p-5">
          <h2 className="text-lg font-semibold">{t('add')}</h2>
          <Hidden locale={locale} org={org} programId={id} cohortId={cohortId} timezone={tz} />
          <SessionFields timezone={tz} labels={{
            title: t('fields.title'), startsAt: t('fields.startsAt'), startsAtHint: t('fields.startsAtHint', { zone: zoneName(tz, locale) }),
            duration: t('fields.duration'), location: t('fields.location'), locationHint: t('fields.locationHint'), notes: t('fields.notes'),
          }} />
          <button className={buttonClass}>{t('create')}</button>
        </form>
      )}
    </section>
  );
}
