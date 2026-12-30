import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import type { ProgramView } from '@foroz/contracts';
import { isLocale } from '@/i18n/routing';
import { api } from '@/lib/api';
import { StatusBadge, windowText } from './shared';

export default async function ProgramsPage({ params }: PageProps<'/[locale]/o/[org]/programs'>) {
  const { locale, org } = await params;
  if (!isLocale(locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations('Programs');

  const res = await api<{ items: ProgramView[]; canCreate: boolean }>(`/o/${encodeURIComponent(org)}/programs`);
  if (res.status === 401) redirect(`/${locale}/sign-in`);
  if (res.status !== 200 || !res.data) notFound();
  const { items, canCreate } = res.data;
  const base = `/${locale}/o/${org}/programs`;

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">{t('title')}</h1>
        {canCreate && (
          <Link href={`${base}/new`} className="rounded-md bg-blue-700 px-4 py-2 font-semibold text-white hover:bg-blue-800">
            {t('new')}
          </Link>
        )}
      </div>

      {items.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 bg-white p-6 text-slate-600">
          {canCreate ? t('emptyCanCreate') : t('empty')}
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-slate-100 text-slate-700">
              <tr>
                <th scope="col" className="px-4 py-2 text-start font-medium">{t('name')}</th>
                <th scope="col" className="px-4 py-2 text-start font-medium">{t('status')}</th>
                <th scope="col" className="px-4 py-2 text-start font-medium">{t('window')}</th>
                <th scope="col" className="px-4 py-2 text-start font-medium">{t('capacity')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-200">
              {items.map((p) => (
                <tr key={p.id}>
                  <td className="px-4 py-3">
                    <Link href={`${base}/${p.id}`} className="font-medium text-blue-700 underline-offset-2 hover:underline"><bdi>{p.name}</bdi></Link>
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={p.status} label={t(`statuses.${p.status}`)} />
                    {p.applicationsOpen && <span className="ms-2 text-xs text-green-800">{t('openNow')}</span>}
                  </td>
                  <td className="px-4 py-3 text-slate-700">{windowText(p, locale, t('notSet'))}</td>
                  <td className="px-4 py-3 text-slate-700">{p.capacity ?? t('unlimited')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
