import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { isLocale } from '@/i18n/routing';
import { api } from '@/lib/api';

interface Grant { role: string; scopeType: string; scopeId: string | null }
interface Org { slug: string; name: string; myRoles: Grant[] }
interface Member { userId: string; email: string; displayName: string | null; status: string; roles: Grant[] }

export default async function OrgPage({ params }: PageProps<'/[locale]/o/[org]'>) {
  const { locale, org } = await params;
  if (!isLocale(locale)) notFound();
  setRequestLocale(locale);
  const [t, tRole, tStatus] = await Promise.all([getTranslations('Org'), getTranslations('Roles'), getTranslations('Status')]);

  const res = await api<Org>(`/o/${encodeURIComponent(org)}`);
  if (res.status === 401) redirect(`/${locale}/sign-in`);
  if (res.status !== 200 || !res.data) notFound();
  const members = await api<{ items: Member[] }>(`/o/${encodeURIComponent(org)}/members`);

  // Dari and Pashto use the Arabic comma.
  const separator = locale === 'en' ? ', ' : '، ';
  const roleNames = (grants: Grant[]) =>
    grants.length ? grants.map((g) => tRole(g.role as 'org_owner')).join(separator) : t('noRole');

  return (
    <section className="space-y-8">
      <div>
        <h1 className="text-2xl font-bold">{res.data.name}</h1>
        <p className="mt-1 text-slate-600">
          {t('yourRoles')}: {roleNames(res.data.myRoles)}
        </p>
      </div>

      <Link href={`/${locale}/o/${org}/programs`}
        className="block rounded-lg border border-slate-200 bg-white p-5 hover:border-blue-300 hover:bg-blue-50">
        <span className="text-lg font-semibold text-blue-800">{t('programs')}</span>
        <span className="mt-1 block text-slate-600">{t('programsIntro')}</span>
      </Link>
      <Link href={`/${locale}/o/${org}/reviews`}
        className="block rounded-lg border border-slate-200 bg-white p-5 hover:border-blue-300 hover:bg-blue-50">
        <span className="text-lg font-semibold text-blue-800">{t('reviews')}</span>
        <span className="mt-1 block text-slate-600">{t('reviewsIntro')}</span>
      </Link>
      <Link href={`/${locale}/o/${org}/consents`}
        className="block rounded-lg border border-slate-200 bg-white p-5 hover:border-blue-300 hover:bg-blue-50">
        <span className="text-lg font-semibold text-blue-800">{t('consents')}</span>
        <span className="mt-1 block text-slate-600">{t('consentsIntro')}</span>
      </Link>

      {members.status === 200 && members.data && (
        <div>
          <h2 className="mb-3 text-lg font-semibold">{t('members')}</h2>
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white">
            <table className="w-full text-start text-sm">
              <thead className="bg-slate-100 text-slate-700">
                <tr>
                  <th scope="col" className="px-4 py-2 text-start font-medium">{t('email')}</th>
                  <th scope="col" className="px-4 py-2 text-start font-medium">{t('roles')}</th>
                  <th scope="col" className="px-4 py-2 text-start font-medium">{t('status')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {members.data.items.map((m) => (
                  <tr key={m.userId}>
                    <td className="px-4 py-2"><bdi dir="ltr">{m.email}</bdi></td>
                    <td className="px-4 py-2">{roleNames(m.roles)}</td>
                    <td className="px-4 py-2">{tStatus(m.status as 'active')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
