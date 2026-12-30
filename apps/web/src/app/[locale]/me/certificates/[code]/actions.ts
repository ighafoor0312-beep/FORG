'use server';

import { redirect } from 'next/navigation';
import { OrgSlug } from '@foroz/contracts';
import { api } from '@/lib/api';
import { isLocale, routing } from '@/i18n/routing';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const CODE = /^[0-9A-Z]{4}-[0-9A-Z]{4}-[0-9A-Z]{4}$/;

/** The holder chooses whether the public verification page shows their name. */
export async function setShowName(formData: FormData) {
  const locale = isLocale(String(formData.get('locale'))) ? String(formData.get('locale')) : routing.defaultLocale;
  const org = OrgSlug.safeParse(formData.get('org'));
  const programId = String(formData.get('programId') ?? '');
  const code = String(formData.get('code') ?? '');
  if (!org.success || !UUID.test(programId) || !CODE.test(code)) redirect(`/${locale}/me`);
  const page = `/${locale}/me/certificates/${code}`;
  const res = await api(`/public/o/${org.data}/programs/${programId}/certificate`, {
    method: 'PUT', body: { showName: formData.get('showName') === 'true' },
  });
  if (res.status === 401) redirect(`/${locale}/sign-in?next=${encodeURIComponent(page.slice(locale.length + 1))}`);
  redirect(`${page}?privacy=${res.status === 200 ? 'saved' : 'failed'}`);
}
