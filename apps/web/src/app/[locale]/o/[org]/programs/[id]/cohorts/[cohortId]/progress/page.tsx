import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { pickText, type CohortProgressView, type CourseProgress } from '@foroz/contracts';
import { isLocale } from '@/i18n/routing';
import { api } from '@/lib/api';

/**
 * A cohort's participants against the program's courses. On a phone the table
 * scrolls sideways; each name opens that participant's page.
 */
export default async function CohortProgressPage({ params }: PageProps<'/[locale]/o/[org]/programs/[id]/cohorts/[cohortId]/progress'>) {
  const { locale, org, id, cohortId } = await params;
  if (!isLocale(locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations('Progress');

  const res = await api<CohortProgressView>(`/o/${encodeURIComponent(org)}/cohorts/${encodeURIComponent(cohortId)}/progress`);
  if (res.status === 401) redirect(`/${locale}/sign-in`);
  if (res.status !== 200 || !res.data || res.data.program.id !== id) notFound();
  const { cohort, program, courses, rows, pendingCount } = res.data;

  const cell = (p: CourseProgress) => {
    const label = p.current ? t(`short.${p.current.status}`) : '—';
    const tone = p.current?.status === 'completed' ? 'bg-green-100 text-green-900' : p.current?.status === 'in_progress' ? 'bg-blue-50 text-blue-900' : 'text-slate-500';
    return (
      <span className="inline-flex items-center gap-1">
        <span className={`rounded px-1.5 py-0.5 ${tone}`}>{label}{p.current?.percent != null && p.current.status === 'in_progress' ? ` ${p.current.percent}%` : ''}</span>
        {p.pending && <span title={t('pendingBadge')} className="rounded bg-amber-100 px-1.5 py-0.5 text-amber-900">{t('pendingShort')}</span>}
      </span>
    );
  };

  return (
    <section className="space-y-6">
      <Link href={`/${locale}/o/${org}/programs/${id}/cohorts/${cohortId}`} className="text-sm text-blue-700 underline">{t('backToSessions')}</Link>
      <div>
        <h1 className="text-2xl font-bold">{t('cohortTitle', { cohort: cohort.name })}</h1>
        <p className="mt-1 text-slate-600"><bdi>{program.name}</bdi></p>
      </div>
      {pendingCount > 0 && (
        <p role="status" className="rounded-md border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">{t('pendingCount', { count: pendingCount })}</p>
      )}
      {courses.length === 0 ? (
        <p className="text-slate-600">
          {t('noCourses')} <Link href={`/${locale}/o/${org}/programs/${id}/courses`} className="text-blue-700 underline">{t('addCourses')}</Link>
        </p>
      ) : rows.length === 0 ? (
        <p className="text-slate-600">{t('nobody')}</p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="min-w-full text-sm">
            <caption className="sr-only">{t('cohortTitle', { cohort: cohort.name })}</caption>
            <thead className="bg-slate-50 text-start">
              <tr>
                <th scope="col" className="px-3 py-2 text-start font-semibold">{t('participant')}</th>
                {courses.map((c) => (
                  <th key={c.id} scope="col" className="px-3 py-2 text-start font-semibold">
                    <bdi>{pickText(c.title, locale)}</bdi>{!c.required && <span className="block text-xs font-normal text-slate-600">{t('optional')}</span>}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((r) => (
                <tr key={r.enrollmentId}>
                  <th scope="row" className="px-3 py-2 text-start font-medium">
                    <Link href={`/${locale}/o/${org}/programs/${id}/participants/${r.enrollmentId}?from=${cohortId}`} className="text-blue-800 underline">
                      <bdi>{r.fullName || t('erased')}</bdi>
                    </Link>
                  </th>
                  {courses.map((c) => <td key={c.id} className="whitespace-nowrap px-3 py-2">{cell(r.progress.find((p) => p.courseId === c.id)!)}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
