import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import type { ProgramReportView } from '@foroz/contracts';
import { isLocale } from '@/i18n/routing';
import { api } from '@/lib/api';

const STEPS = ['started', 'submitted', 'selected', 'offered', 'accepted', 'enrolled', 'completed', 'certified'] as const;

/** How far people got through the program, plus the counts behind it, and the participant export. */
export default async function ReportPage({ params }: PageProps<'/[locale]/o/[org]/programs/[id]/report'>) {
  const { locale, org, id } = await params;
  if (!isLocale(locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations('Report');
  const res = await api<ProgramReportView>(`/o/${encodeURIComponent(org)}/programs/${encodeURIComponent(id)}/report`);
  if (res.status === 401) redirect(`/${locale}/sign-in`);
  if (res.status !== 200 || !res.data) notFound();
  const r = res.data;
  const top = Math.max(r.funnel.started, 1);
  const pct = (n: number) => Math.round((n / top) * 100);
  const table = (title: string, rows: [string, number][]) => (
    <div className="rounded-lg border border-slate-200 bg-white p-4">
      <h3 className="font-semibold">{title}</h3>
      <table className="mt-2 w-full text-sm">
        <tbody>
          {rows.map(([label, n]) => (
            <tr key={label} className="border-t border-slate-100 first:border-0">
              <td className="py-1 text-slate-700">{label}</td>
              <td className="py-1 text-end tabular-nums">{t('n', { n })}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <section className="space-y-6">
      <Link href={`/${locale}/o/${org}/programs/${id}`} className="text-sm text-blue-700 underline"><bdi>{r.program.name}</bdi></Link>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold">{t('title')}</h1>
          <p className="mt-1 text-slate-600">{t('intro')}</p>
        </div>
        <a href={`/${locale}/o/${org}/programs/${id}/report/participants.csv`} download
          className="rounded-md border border-slate-300 bg-white px-4 py-2 font-medium hover:bg-slate-100">{t('export')}</a>
      </div>
      <p className="text-xs text-slate-600">{t('exportHint')}</p>

      <div className="rounded-lg border border-slate-200 bg-white p-5">
        <h2 className="text-lg font-semibold">{t('funnel')}</h2>
        {r.funnel.started === 0 ? <p className="mt-2 text-slate-600">{t('empty')}</p> : (
          <ol className="mt-4 space-y-2">
            {STEPS.map((step) => {
              const n = r.funnel[step];
              return (
                <li key={step} className="grid grid-cols-[9rem_1fr] items-center gap-3 text-sm sm:grid-cols-[12rem_1fr]"
                  title={t('tooltip', { step: t(`steps.${step}`), n, percent: pct(n) })}>
                  <span className="text-slate-700">{t(`steps.${step}`)}</span>
                  <span className="flex items-center gap-2">
                    <span className="block flex-1">
                      <span className="block h-5 rounded-e bg-blue-700" style={{ width: `${pct(n)}%`, minWidth: n > 0 ? '4px' : 0 }} />
                    </span>
                    <span className="w-24 shrink-0 whitespace-nowrap tabular-nums text-slate-900">{t('countPercent', { n, percent: pct(n) })}</span>
                  </span>
                </li>
              );
            })}
          </ol>
        )}
        <p className="mt-4 text-xs text-slate-600">{t('funnelHint')}</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        {table(t('applications'), [[t('a.draft'), r.applications.draft], [t('a.submitted'), r.applications.submitted], [t('a.withdrawn'), r.applications.withdrawn]])}
        {table(t('decisions'), [[t('d.selected'), r.decisions.selected], [t('d.waitlisted'), r.decisions.waitlisted], [t('d.rejected'), r.decisions.rejected], [t('d.undecided'), r.decisions.undecided]])}
        {table(t('offers'), [[t('o.pending'), r.offers.pending], [t('o.accepted'), r.offers.accepted], [t('o.declined'), r.offers.declined], [t('o.expired'), r.offers.expired], [t('o.withdrawn'), r.offers.withdrawn]])}
        {table(t('enrollments'), [[t('e.active'), r.enrollments.active], [t('e.completed'), r.enrollments.completed], [t('e.did_not_complete'), r.enrollments.did_not_complete], [t('e.withdrawn'), r.enrollments.withdrawn], [t('c.valid'), r.certificates.valid], [t('c.revoked'), r.certificates.revoked]])}
      </div>

      {r.cohorts.length > 0 && (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white p-4">
          <h3 className="font-semibold">{t('byCohort')}</h3>
          <table className="mt-2 w-full text-sm">
            <thead><tr className="text-slate-600"><th className="py-1 text-start font-medium">{t('cohort')}</th><th className="py-1 text-end font-medium">{t('e.active')}</th><th className="py-1 text-end font-medium">{t('e.completed')}</th><th className="py-1 text-end font-medium">{t('e.did_not_complete')}</th></tr></thead>
            <tbody>
              {r.cohorts.map((c) => (
                <tr key={c.id ?? 'none'} className="border-t border-slate-100">
                  <td className="py-1"><bdi>{c.name ?? t('noCohort')}</bdi></td>
                  <td className="py-1 text-end tabular-nums">{t('n', { n: c.active })}</td>
                  <td className="py-1 text-end tabular-nums">{t('n', { n: c.completed })}</td>
                  <td className="py-1 text-end tabular-nums">{t('n', { n: c.did_not_complete })}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
