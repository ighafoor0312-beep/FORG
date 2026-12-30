import { getTranslations } from 'next-intl/server';
import { pickText, type MyCourseProgress } from '@foroz/contracts';
import { formatDate } from '@/lib/time';
import { submitProgress } from './actions';

const NOTICES = ['sent', 'pending', 'invalid', 'failed'] as const;
const inputClass = 'mt-1 w-full rounded-md border border-slate-300 px-3 py-2';

/**
 * The participant's courses: what counts so far, what is waiting for staff, and a
 * form to send an update. Works without JavaScript.
 */
export async function MyCourses({ courses, locale, hidden, notice, noticeCourse }: {
  courses: MyCourseProgress[]; locale: string; hidden: { org: string; programId: string; locale: string };
  notice?: string; noticeCourse?: string;
}) {
  if (!courses.length) return null;
  const t = await getTranslations('MyCourses');
  const code = NOTICES.find((n) => n === notice);
  return (
    <section id="courses" className="space-y-3">
      <h2 className="text-lg font-semibold">{t('title')}</h2>
      <p className="text-sm text-slate-600">{t('intro')}</p>
      <ul className="space-y-3">
        {courses.map((c) => {
          const title = pickText(c.title, locale);
          const description = pickText(c.description, locale);
          const last = c.lastSubmission;
          const done = c.current?.status === 'completed';
          return (
            <li key={c.courseId} className="rounded-lg border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h3 className="font-semibold"><bdi>{title}</bdi></h3>
                <span className={`rounded-full px-2 py-0.5 text-sm ${done ? 'bg-green-100 text-green-900' : 'bg-slate-100 text-slate-700'}`}>
                  {c.current ? t(`status.${c.current.status}`) : t('status.not_started')}
                  {c.current?.percent != null && c.current.status !== 'completed' ? ` · ${c.current.percent}%` : ''}
                </span>
              </div>
              <p className="text-sm text-slate-600">
                {c.required ? t('required') : t('optional')}
                {c.dueOn && <> · {t('due', { date: formatDate(c.dueOn, locale) })}</>}
              </p>
              {description && <p dir="auto" className="mt-1 text-sm text-slate-700">{description}</p>}
              {c.url && (
                <a href={c.url} target="_blank" rel="noopener noreferrer" className="mt-1 inline-block text-sm font-medium text-blue-700 underline">
                  {t('open')}
                </a>
              )}
              {code && noticeCourse === c.courseId && (
                <p role={code === 'sent' ? 'status' : 'alert'} className={`mt-2 rounded-md border p-2 text-sm ${code === 'sent'
                  ? 'border-green-200 bg-green-50 text-green-800' : 'border-red-200 bg-red-50 text-red-800'}`}>{t(`notices.${code}`)}</p>
              )}
              {c.pending ? (
                <p className="mt-2 rounded-md bg-amber-50 p-2 text-sm text-amber-900">{t('waiting', { status: t(`status.${c.pending.status}`) })}</p>
              ) : last?.verification === 'rejected' ? (
                <p className="mt-2 rounded-md bg-red-50 p-2 text-sm text-red-900">
                  {t('rejected')} <bdi dir="auto">{last.reviewNote}</bdi>
                </p>
              ) : null}
              {!c.pending && !done && (
                <details className="mt-3">
                  <summary className="cursor-pointer text-sm font-medium text-blue-800">{t('update')}</summary>
                  <form action={submitProgress} className="mt-2 space-y-3">
                    <input type="hidden" name="org" value={hidden.org} />
                    <input type="hidden" name="programId" value={hidden.programId} />
                    <input type="hidden" name="locale" value={hidden.locale} />
                    <input type="hidden" name="courseId" value={c.courseId} />
                    <fieldset>
                      <legend className="text-sm font-medium">{t('whereAreYou')}</legend>
                      <div className="mt-1 flex flex-wrap gap-4">
                        {(['in_progress', 'completed'] as const).map((st) => (
                          <label key={st} className="flex items-center gap-1.5 text-sm">
                            <input type="radio" name="status" value={st} required className="h-4 w-4" />{t(`status.${st}`)}
                          </label>
                        ))}
                      </div>
                    </fieldset>
                    <label className="block text-sm font-medium">{t('percent')}
                      <input name="percent" inputMode="numeric" pattern="[0-9۰-۹٠-٩]{1,3}" maxLength={3} className={`${inputClass} max-w-28`} />
                    </label>
                    <label className="block text-sm font-medium">{t('evidence')}
                      <input name="evidenceUrl" type="url" maxLength={500} dir="ltr" placeholder="https://" className={inputClass} />
                      <span className="mt-1 block text-xs font-normal text-slate-600">{t('evidenceHint')}</span>
                    </label>
                    <label className="block text-sm font-medium">{t('note')}
                      <textarea name="note" rows={2} maxLength={1000} dir="auto" className={inputClass} />
                    </label>
                    <button className="rounded-md bg-blue-700 px-4 py-2 font-semibold text-white hover:bg-blue-800">{t('send')}</button>
                  </form>
                </details>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
