import { notFound, redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { isLocale } from '@/i18n/routing';
import { api } from '@/lib/api';

interface Membership { slug: string; name: string; status: string }

export default async function HomePage({ params }: PageProps<'/[locale]'>) {
  const { locale } = await params;
  // Paths like /robots.txt land here too; reject them before calling the API.
  if (!isLocale(locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations('Home');
  const res = await api<{ items: Membership[] }>('/me/memberships');
  if (res.status === 401) redirect(`/${locale}/sign-in`);
  const items = res.data?.items.filter((m) => m.status === 'active') ?? [];
  // Participants who are not staff anywhere go straight to their programs.
  if (items.length === 0) {
    const mine = await api<{ items: unknown[] }>('/me/programs');
    if (mine.data?.items.length) redirect(`/${locale}/me`);
  }

  return (
    <section>
      <h1 className="mb-6 text-2xl font-bold">{t('title')}</h1>
      {items.length === 0 ? (
        <p className="rounded-lg border border-dashed border-slate-300 bg-white p-6 text-slate-600">{t('empty')}</p>
      ) : (
        <ul className="divide-y divide-slate-200 rounded-lg border border-slate-200 bg-white">
          {items.map((m) => (
            <li key={m.slug}>
              <a href={`/${locale}/o/${m.slug}`} className="flex items-center justify-between gap-4 px-4 py-4 hover:bg-slate-50">
                <span className="font-medium">{m.name}</span>
                <span className="text-sm text-blue-700">{t('open')}</span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
