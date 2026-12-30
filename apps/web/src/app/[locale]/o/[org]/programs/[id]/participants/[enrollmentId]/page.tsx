import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { pickText, ProgressStatus, type ParticipantProgressView, type ProgressRecordView } from '@foroz/contracts';
import { isLocale } from '@/i18n/routing';
import { api } from '@/lib/api';
import { formatDate, formatInstant } from '@/lib/time';
import { recordProgress, reviewProgress } from './actions';
import { PROGRESS_ERRORS, PROGRESS_NOTICES, type ProgressError, type ProgressNotice } from './codes';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const inputClass = 'mt-1 w-full rounded-md border border-slate-300 px-3 py-2';

/** One participant's progress on each course, submissions to review, and the full history. */
export default async function ParticipantPage({ params, searchParams }: PageProps<'/[locale]/o/[org]/programs/[id]/participants/[enrollmentId]'>) {
  const { locale, org, id, enrollmentId } = await params;
  if (!isLocale(locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations('Progress');
  const query = await searchParams;
  const error = PROGRESS_ERRORS.find((k) => k === query.error) as ProgressError | undefined;
  const notice = PROGRESS_NOTICES.find((k) => k === query.ok) as ProgressNotice | undefined;
  const at = typeof query.at === 'string' ? query.at : undefined;
  const from = typeof query.from === 'string' && UUID.test(query.from) ? query.from : undefined;

  const res = await api<ParticipantProgressView>(`/o/${encodeURIComponent(org)}/enrollments/${encodeURIComponent(enrollmentId)}/progress`);
  if (res.status === 401) redirect(`/${locale}/sign-in`);
  if (res.status !== 200 || !res.data || res.data.program.id !== id) notFound();
  const { enrollment, program, courses, progress, history, canRecord } = res.data;
  const tz = program.timezone;
  const courseName = (cid: string) => pickText(courses.find((c) => c.id === cid)?.title, locale);
  const back = from ?? enrollment.cohortId;
  const hidden = (
    <>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="org" value={org} />
      <input type="hidden" name="programId" value={id} />
      <input type="hidden" name="enrollmentId" value={enrollment.id} />
      {from && <input type="hidden" name="from" value={from} />}
    </>
  );
  const alert = (where?: string) => error && (where === at) && (
    <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">{t(`errors.${error}`)}</p>
  );
  const describe = (r: ProgressRecordView) => [
    t(`status.${r.status}`), r.percent != null ? `${r.percent}%` : null,
  ].filter(Boolean).join(' · ');
  const pending = progress.filter((p) => p.pending).map((p) => p.pending!);
  const active = courses.filter((c) => !c.archived);

  return (
    <section className="space-y-6">
      <Link href={back ? `/${locale}/o/${org}/programs/${id}/cohorts/${back}/progress` : `/${locale}/o/${org}/programs/${id}/cohorts`}
        className="text-sm text-blue-700 underline">{t('backToCohort')}</Link>
      <div>
        <h1 className="text-2xl font-bold"><bdi>{enrollment.fullName || t('erased')}</bdi></h1>
        <p className="text-slate-600"><bdi>{program.name}</bdi>{enrollment.status !== 'active' && <> · {t(`enrollment.${enrollment.status}`)}</>}</p>
      </div>
      {notice && <p role="status" className="rounded-md border border-green-200 bg-green-50 p-3 text-sm text-green-800">{t(`notices.${notice}`)}</p>}

      {pending.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-lg font-semibold">{t('toReview', { count: pending.length })}</h2>
          {pending.map((r) => (
            <div key={r.id} id={`r-${r.id}`} className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-4">
              <p className="font-medium"><bdi>{courseName(r.courseId)}</bdi>: {describe(r)}</p>
              <p className="text-sm text-slate-700">{t('submittedAt', { when: formatInstant(r.createdAt, tz, locale) })}</p>
              {r.note && <p dir="auto" className="text-sm">{r.note}</p>}
              {r.evidenceUrl && <a href={r.evidenceUrl} target="_blank" rel="noopener noreferrer nofollow" dir="ltr" className="block truncate text-sm text-blue-700 underline">{r.evidenceUrl}</a>}
              {alert(r.id)}
              {canRecord && (
                <form action={reviewProgress} className="space-y-2">
                  {hidden}<input type="hidden" name="recordId" value={r.id} />
                  <label className="block text-sm font-medium">{t('reviewNote')}
                    <input name="note" maxLength={1000} dir="auto" className={inputClass} />
                    <span className="mt-1 block text-xs font-normal text-slate-600">{t('reviewNoteHint')}</span>
                  </label>
                  <div className="flex flex-wrap gap-2">
                    <button name="decision" value="verified" className="rounded-md bg-green-700 px-4 py-2 font-semibold text-white hover:bg-green-800">{t('verify')}</button>
                    <button name="decision" value="rejected" className="rounded-md border border-slate-300 bg-white px-4 py-2 hover:bg-slate-100">{t('reject')}</button>
                  </div>
                </form>
              )}
            </div>
          ))}
        </div>
      )}

      <div className="space-y-2">
        <h2 className="text-lg font-semibold">{t('courses')}</h2>
        {courses.length === 0 ? <p className="text-slate-600">{t('noCourses')}</p> : (
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
            {courses.map((c) => {
              const p = progress.find((x) => x.courseId === c.id)!;
              return (
                <li key={c.id} className="flex flex-wrap items-baseline justify-between gap-2 px-4 py-3">
                  <span className={c.archived ? 'text-slate-500' : ''}>
                    <bdi>{pickText(c.title, locale)}</bdi>
                    <span className="ms-2 text-sm text-slate-600">{c.archived ? t('archived') : c.required ? t('required') : t('optional')}</span>
                  </span>
                  <span className="text-sm">
                    {p.current ? `${t(`status.${p.current.status}`)}${p.current.percent != null ? ` · ${p.current.percent}%` : ''}` : t('status.not_started')}
                    {p.current && <span className="ms-2 text-slate-600">{formatDate(p.current.at.slice(0, 10), locale)}</span>}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {canRecord && enrollment.status === 'active' && active.length > 0 && (
        <form id="record" action={recordProgress} className="space-y-3 rounded-lg border border-slate-200 bg-white p-5">
          <h2 className="text-lg font-semibold">{t('record')}</h2>
          {alert(undefined)}
          {hidden}
          <label className="block text-sm font-medium">{t('course')}
            <select name="courseId" required className={inputClass}>
              {active.map((c) => <option key={c.id} value={c.id}>{pickText(c.title, locale)}</option>)}
            </select>
          </label>
          <fieldset>
            <legend className="text-sm font-medium">{t('statusField')}</legend>
            <div className="mt-1 flex flex-wrap gap-4">
              {ProgressStatus.options.map((st) => (
                <label key={st} className="flex items-center gap-1.5 text-sm">
                  <input type="radio" name="status" value={st} required className="h-4 w-4" />{t(`status.${st}`)}
                </label>
              ))}
            </div>
          </fieldset>
          <label className="block text-sm font-medium">{t('percent')}
            <input name="percent" inputMode="numeric" pattern="[0-9۰-۹٠-٩]{1,3}" maxLength={3} className={`${inputClass} max-w-28`} />
          </label>
          <label className="block text-sm font-medium">{t('note')}
            <input name="note" maxLength={1000} dir="auto" className={inputClass} />
          </label>
          <button className="rounded-md bg-blue-700 px-4 py-2 font-semibold text-white hover:bg-blue-800">{t('save')}</button>
          <p className="text-xs text-slate-600">{t('recordHint')}</p>
        </form>
      )}

      <div className="space-y-2">
        <h2 className="text-lg font-semibold">{t('history')}</h2>
        {history.length === 0 ? <p className="text-slate-600">{t('noHistory')}</p> : (
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white text-sm">
            {history.map((r) => (
              <li key={r.id} className="px-4 py-2">
                <span className="font-medium"><bdi>{courseName(r.courseId)}</bdi></span>: {describe(r)}
                <span className="ms-2 text-slate-600">
                  {formatInstant(r.createdAt, tz, locale)} · {t(`source.${r.source}`)}
                  {r.source === 'participant' && <> · {t(`verification.${r.verification}`)}</>}
                </span>
                {r.reviewNote && <span className="block text-slate-700" dir="auto">{r.reviewNote}</span>}
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}
