import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { AttendanceStatus, type SessionDetailView } from '@foroz/contracts';
import { isLocale } from '@/i18n/routing';
import { api } from '@/lib/api';
import { formatInstant, zoneName } from '@/lib/time';
import { saveAttendance, setSessionStatus, updateSession } from '../../actions';
import { SESSION_ERRORS, SESSION_NOTICES, type SessionError, type SessionNotice } from '../../codes';
import { Hidden, SessionFields, attendanceSummary, buttonClass } from '../../shared';

const STATUSES = AttendanceStatus.options;

/**
 * One session: its details, and the attendance form once it has started. One radio
 * group per participant, so it works without JavaScript on any phone.
 */
export default async function SessionPage({ params, searchParams }: PageProps<'/[locale]/o/[org]/programs/[id]/cohorts/[cohortId]/sessions/[sessionId]'>) {
  const { locale, org, id, cohortId, sessionId } = await params;
  if (!isLocale(locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations('Sessions');
  const query = await searchParams;
  const error = SESSION_ERRORS.find((k) => k === query.error) as SessionError | undefined;
  const notice = SESSION_NOTICES.find((k) => k === query.ok) as SessionNotice | undefined;

  const res = await api<SessionDetailView>(`/o/${encodeURIComponent(org)}/class-sessions/${encodeURIComponent(sessionId)}`);
  if (res.status === 401) redirect(`/${locale}/sign-in`);
  if (res.status !== 200 || !res.data || res.data.cohort.id !== cohortId || res.data.program.id !== id) notFound();
  const { session: s, roster, cohort, program, canRecord } = res.data;
  const tz = program.timezone;
  const started = Date.parse(s.startsAt) <= Date.now();
  const cancelled = s.status === 'cancelled';
  const hidden = <Hidden locale={locale} org={org} programId={id} cohortId={cohortId} timezone={tz} sessionId={s.id} />;
  const isLink = /^https?:\/\//i.test(s.location);

  return (
    <section className="space-y-6">
      <Link href={`/${locale}/o/${org}/programs/${id}/cohorts/${cohortId}`} className="text-sm text-blue-700 underline">
        {t('title', { cohort: cohort.name })}
      </Link>
      <div>
        <h1 className={`text-2xl font-bold ${cancelled ? 'text-slate-500 line-through' : ''}`}><bdi>{s.title}</bdi></h1>
        {cancelled && <p className="font-medium text-slate-700">{t('cancelledBadge')}</p>}
        <p className="mt-1 text-slate-700">
          {formatInstant(s.startsAt, tz, locale)} ({zoneName(tz, locale)}) · {t('minutes', { count: s.durationMinutes })}
        </p>
        {s.location && (
          <p className="text-slate-700">
            {isLink ? <a href={s.location} className="text-blue-700 underline" rel="noopener noreferrer" target="_blank" dir="ltr">{s.location}</a> : <bdi>{s.location}</bdi>}
          </p>
        )}
        {s.notes && <p dir="auto" className="mt-2 whitespace-pre-line text-slate-700">{s.notes}</p>}
      </div>

      {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">{t(`errors.${error}`)}</p>}
      {notice && <p role="status" className="rounded-md border border-green-200 bg-green-50 p-3 text-sm text-green-800">{t(`notices.${notice}`)}</p>}

      <div id="attendance" className="space-y-3">
        <h2 className="text-lg font-semibold">{t('attendance')}</h2>
        {attendanceSummary(s.attendance, (k, n) => t(`counts.${k}`, { count: n })) && (
          <p className="text-sm text-slate-700">{attendanceSummary(s.attendance, (k, n) => t(`counts.${k}`, { count: n }))}</p>
        )}
        {roster.length === 0 ? (
          <p className="text-slate-600">{t('nobodyInCohort')}</p>
        ) : cancelled || !started || !canRecord ? (
          <>
            {canRecord && <p className="text-sm text-slate-600">{cancelled ? t('cancelledNoAttendance') : t('notStartedYet')}</p>}
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
              {roster.map((r) => (
                <li key={r.enrollmentId} className="flex justify-between gap-2 px-4 py-2 text-sm">
                  <bdi>{r.fullName || t('erased')}</bdi>
                  <span className="text-slate-600">{r.status ? t(`statuses.${r.status}`) : '—'}</span>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <form action={saveAttendance} className="space-y-3">
            {hidden}
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
              {roster.map((r) => (
                <li key={r.enrollmentId} className="px-4 py-3">
                  <fieldset>
                    <legend className="font-medium">
                      <bdi>{r.fullName || t('erased')}</bdi>
                      {!r.inCohort && <span className="ms-2 text-sm font-normal text-slate-600">{t('leftCohort')}</span>}
                    </legend>
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2">
                      {STATUSES.map((st) => (
                        <label key={st} className="flex items-center gap-1.5 text-sm">
                          <input type="radio" name={`status:${r.enrollmentId}`} value={st} defaultChecked={r.status === st} className="h-4 w-4" />
                          {t(`statuses.${st}`)}
                        </label>
                      ))}
                    </div>
                  </fieldset>
                </li>
              ))}
            </ul>
            <p className="text-xs text-slate-600">{t('attendanceHint')}</p>
            <button className={buttonClass}>{t('saveAttendance')}</button>
          </form>
        )}
      </div>

      {canRecord && (
        <div className="space-y-4">
          {!cancelled && (
            <details className="rounded-lg border border-slate-200 bg-white p-4">
              <summary className="cursor-pointer font-medium text-blue-800">{t('edit')}</summary>
              <form action={updateSession} className="mt-3 space-y-3">
                {hidden}
                <SessionFields timezone={tz} session={s} labels={{
                  title: t('fields.title'), startsAt: t('fields.startsAt'), startsAtHint: t('fields.startsAtHint', { zone: zoneName(tz, locale) }),
                  duration: t('fields.duration'), location: t('fields.location'), locationHint: t('fields.locationHint'), notes: t('fields.notes'),
                }} />
                <button className={buttonClass}>{t('save')}</button>
              </form>
            </details>
          )}
          <form action={setSessionStatus}>
            {hidden}
            <input type="hidden" name="status" value={cancelled ? 'scheduled' : 'cancelled'} />
            <button className="rounded-md border border-slate-300 bg-white px-4 py-2 hover:bg-slate-100">
              {cancelled ? t('restore') : t('cancel')}
            </button>
            {!cancelled && <p className="mt-1 text-xs text-slate-600">{t('cancelHint')}</p>}
          </form>
        </div>
      )}
    </section>
  );
}
