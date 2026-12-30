import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import type { MyReviewItem } from '@foroz/contracts';
import { isLocale } from '@/i18n/routing';
import { api } from '@/lib/api';

export default async function MyReviewsPage({ params }: PageProps<'/[locale]/o/[org]/reviews'>) {
  const { locale, org } = await params;
  if (!isLocale(locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations('Review');

  const res = await api<{ items: MyReviewItem[] }>(`/o/${encodeURIComponent(org)}/my-reviews`);
  if (res.status === 401) redirect(`/${locale}/sign-in`);
  if (res.status !== 200 || !res.data) notFound();
  const todo = res.data.items.filter((i) => !i.reviewed);
  const done = res.data.items.filter((i) => i.reviewed);

  const list = (items: MyReviewItem[]) => (
    <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200 bg-white">
      {items.map((i) => (
        <li key={i.applicationId}>
          <Link href={`/${locale}/o/${org}/applications/${i.applicationId}`} className="flex flex-wrap justify-between gap-2 px-4 py-3 hover:bg-blue-50">
            <span className="font-medium text-blue-800">{i.applicantName ? <bdi>{i.applicantName}</bdi> : i.label}</span>
            <span className="text-sm text-slate-600"><bdi>{i.program.name}</bdi></span>
          </Link>
        </li>
      ))}
    </ul>
  );

  return (
    <section className="space-y-6">
      <Link href={`/${locale}/o/${org}`} className="text-sm text-blue-700 underline">{t('backToOrg')}</Link>
      <h1 className="text-2xl font-bold">{t('myReviews')}</h1>
      <div className="space-y-2">
        <h2 className="text-lg font-semibold">{t('toReview', { count: todo.length })}</h2>
        {todo.length ? list(todo) : <p className="text-slate-600">{t('nothingToReview')}</p>}
      </div>
      {done.length > 0 && (
        <div className="space-y-2">
          <h2 className="text-lg font-semibold">{t('reviewed', { count: done.length })}</h2>
          {list(done)}
        </div>
      )}
    </section>
  );
}
