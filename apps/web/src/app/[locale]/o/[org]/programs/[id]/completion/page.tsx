import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import type { CompletionRow, CompletionView } from '@foroz/contracts';
import { isLocale } from '@/i18n/routing';
import { api } from '@/lib/api';
import { formatInstant } from '@/lib/time';
import { decide, reissue, revoke, saveRules } from './actions';
import { COMPLETION_ERRORS, COMPLETION_NOTICES, type CompletionError, type CompletionNotice } from './codes';

const inputClass = 'mt-1 w-full rounded-md border border-slate-300 px-3 py-2';
const ORDER: Record<CompletionRow['status'], number> = { active: 0, completed: 1, did_not_complete: 2, withdrawn: 3 };

/**
 * Completion: each participant against the program's rules, and the program
 * manager's decision. Completing issues a certificate; revoking needs a reason.
 */
export default async function CompletionPage({ params, searchParams }: PageProps<'/[locale]/o/[org]/programs/[id]/completion'>) {
  const { locale, org, id } = await params;
  if (!isLocale(locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations('Completion');
  const query = await searchParams;
  const error = COMPLETION_ERRORS.find((k) => k === query.error) as CompletionError | undefined;
  const notice = COMPLETION_NOTICES.find((k) => k === query.ok) as CompletionNotice | undefined;
  const at = typeof query.at === 'string' ? query.at : undefined;

  const res = await api<CompletionView>(`/o/${encodeURIComponent(org)}/programs/${encodeURIComponent(id)}/completion`);
  if (res.status === 401) redirect(`/${locale}/sign-in`);
  if (res.status !== 200 || !res.data) notFound();
  const { program, rows, canDecide } = res.data;
  const sorted = [...rows].sort((a, b) => ORDER[a.status] - ORDER[b.status] || Number(b.meets.all) - Number(a.meets.all));
  const ready = rows.filter((r) => r.status === 'active' && r.meets.all).length;
  const hidden = (
    <>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="org" value={org} />
      <input type="hidden" name="programId" value={id} />
    </>
  );
  const flash = (where: string) => where === at && (
    <>
      {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">{t(`errors.${error}`)}</p>}
      {notice && <p role="status" className="rounded-md border border-green-200 bg-green-50 p-3 text-sm text-green-800">{t(`notices.${notice}`)}</p>}
    </>
  );
  const mark = (ok: boolean | null) => ok === null ? '' : ok ? '✓ ' : '✗ ';

  return (
    <section className="space-y-6">
      <Link href={`/${locale}/o/${org}/programs/${id}`} className="text-sm text-blue-700 underline"><bdi>{program.name}</bdi></Link>
      <div>
        <h1 className="text-2xl font-bold">{t('title')}</h1>
        <p className="mt-1 text-slate-600">{t('intro')}</p>
      </div>

      <form id="rules" action={saveRules} className="space-y-3 rounded-lg border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-semibold">{t('rules')}</h2>
        {flash('rules')}
        {hidden}
        <label className="block text-sm font-medium">{t('minAttendance')}
          <input name="minAttendancePercent" inputMode="numeric" pattern="[0-9۰-۹٠-٩]{0,3}" maxLength={3} disabled={!canDecide}
            defaultValue={program.minAttendancePercent ?? ''} className={`${inputClass} max-w-28`} />
          <span className="mt-1 block text-xs font-normal text-slate-600">{t('minAttendanceHint')}</span>
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="requireCourses" defaultChecked={program.requireCourses} disabled={!canDecide} className="h-4 w-4" />
          {t('requireCourses')}
        </label>
        <fieldset className="space-y-2 border-t border-slate-100 pt-3">
          <legend className="text-sm font-medium">{t('signer')}</legend>
          <p className="text-xs text-slate-600">{t('signerHint')}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block text-sm">{t('signerName')}
              <input name="certificateSignerName" maxLength={120} dir="auto" disabled={!canDecide}
                defaultValue={program.certificateSignerName} className={inputClass} />
            </label>
            <label className="block text-sm">{t('signerTitle')}
              <input name="certificateSignerTitle" maxLength={120} dir="auto" disabled={!canDecide}
                defaultValue={program.certificateSignerTitle} className={inputClass} />
            </label>
          </div>
        </fieldset>
        {canDecide && <button className="rounded-md bg-blue-700 px-4 py-2 font-semibold text-white hover:bg-blue-800">{t('saveRules')}</button>}
      </form>

      <div className="space-y-3">
        <h2 className="text-lg font-semibold">{t('participants')}</h2>
        {rows.length > 0 && <p className="text-sm text-slate-700">{t('readyCount', { count: ready })}</p>}
        {rows.length === 0 ? <p className="text-slate-600">{t('nobody')}</p> : (
          <ul className="space-y-3">
            {sorted.map((r) => {
              const cert = r.certificate;
              return (
                <li key={r.enrollmentId} id={`p-${r.enrollmentId}`} className="space-y-2 rounded-lg border border-slate-200 bg-white p-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span>
                      <Link href={`/${locale}/o/${org}/programs/${id}/participants/${r.enrollmentId}`} className="font-semibold text-blue-800 underline">
                        <bdi>{r.fullName || t('erased')}</bdi>
                      </Link>
                      {r.cohortName && <span className="ms-2 text-sm text-slate-600"><bdi>{r.cohortName}</bdi></span>}
                    </span>
                    <span className={`rounded-full px-2 py-0.5 text-sm ${r.status === 'completed' ? 'bg-green-100 text-green-900'
                      : r.status === 'active' ? (r.meets.all ? 'bg-blue-50 text-blue-900' : 'bg-amber-50 text-amber-900') : 'bg-slate-100 text-slate-700'}`}>
                      {r.status === 'active' ? (r.meets.all ? t('ready') : t('notReady')) : t(`status.${r.status}`)}
                    </span>
                  </div>
                  <p className="text-sm text-slate-700">
                    {mark(r.meets.attendance)}{r.attendance.percent === null ? t('noAttendance')
                      : t('attendance', { percent: r.attendance.percent, attended: r.attendance.attended, counted: r.attendance.attended + r.attendance.absent })}
                    {r.attendance.excused > 0 && <> · {t('excused', { count: r.attendance.excused })}</>}
                    {' · '}{mark(r.meets.courses)}{r.courses.required ? t('courses', { done: r.courses.done, required: r.courses.required }) : t('noCourses')}
                  </p>
                  {cert && (
                    <p className="text-sm">
                      {cert.revokedAt ? t('revokedOn', { when: formatInstant(cert.revokedAt, program.timezone, locale) }) : t('certificate')}{' '}
                      <a href={`/${locale}/verify/${cert.code}`} dir="ltr" className="font-mono text-blue-700 underline">{cert.code}</a>
                      {cert.revokedAt && cert.revokeReason && <span className="block text-slate-600" dir="auto">{cert.revokeReason}</span>}
                    </p>
                  )}
                  {flash(r.enrollmentId)}
                  {canDecide && r.status === 'active' && (
                    <details className="rounded-md border border-slate-200 p-3">
                      <summary className="cursor-pointer text-sm font-medium text-blue-800">{t('decide')}</summary>
                      <form action={decide} className="mt-3 space-y-3">
                        {hidden}<input type="hidden" name="enrollmentId" value={r.enrollmentId} />
                        <label className="block text-sm font-medium">{r.meets.all ? t('noteOptional') : t('noteRequired')}
                          <input name="note" maxLength={1000} dir="auto" className={inputClass} />
                        </label>
                        <div className="flex flex-wrap gap-2">
                          <button name="outcome" value="completed" className="rounded-md bg-green-700 px-4 py-2 font-semibold text-white hover:bg-green-800">{t('complete')}</button>
                          <button name="outcome" value="did_not_complete" className="rounded-md border border-slate-300 bg-white px-4 py-2 hover:bg-slate-100">{t('didNotComplete')}</button>
                        </div>
                        <p className="text-xs text-slate-600">{t('decideHint')}</p>
                      </form>
                    </details>
                  )}
                  {canDecide && cert && !cert.revokedAt && (
                    <details className="rounded-md border border-slate-200 p-3">
                      <summary className="cursor-pointer text-sm font-medium text-red-800">{t('revoke')}</summary>
                      <form action={revoke} className="mt-3 space-y-2">
                        {hidden}<input type="hidden" name="enrollmentId" value={r.enrollmentId} /><input type="hidden" name="certificateId" value={cert.id} />
                        <label className="block text-sm font-medium">{t('reason')}
                          <input name="reason" required minLength={3} maxLength={1000} dir="auto" className={inputClass} />
                          <span className="mt-1 block text-xs font-normal text-slate-600">{t('reasonHint')}</span>
                        </label>
                        <button className="rounded-md border border-red-300 bg-white px-4 py-2 font-medium text-red-800 hover:bg-red-50">{t('revokeConfirm')}</button>
                      </form>
                    </details>
                  )}
                  {canDecide && r.status === 'completed' && (!cert || cert.revokedAt) && (
                    <form action={reissue}>
                      {hidden}<input type="hidden" name="enrollmentId" value={r.enrollmentId} />
                      <button className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm hover:bg-slate-100">{t('reissue')}</button>
                    </form>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
