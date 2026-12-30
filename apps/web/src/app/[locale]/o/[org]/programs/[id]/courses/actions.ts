'use server';

import { redirect } from 'next/navigation';
import { CreateCourseInput, OrgSlug, UpdateCourseInput } from '@foroz/contracts';
import { api } from '@/lib/api';
import { isLocale, routing } from '@/i18n/routing';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const LOCALES = ['en', 'fa-AF', 'ps'] as const;
const text = (f: FormData, k: string) => String(f.get(k) ?? '').trim();

function context(f: FormData) {
  const locale = isLocale(text(f, 'locale')) ? text(f, 'locale') : routing.defaultLocale;
  const org = OrgSlug.safeParse(text(f, 'org'));
  const programId = text(f, 'programId');
  if (!org.success || !UUID.test(programId)) redirect(`/${locale}`);
  return { org: org.data, programId, page: `/${locale}/o/${org.data}/programs/${programId}/courses` };
}

/** Title and description come as title.en, title.fa-AF, title.ps and the same for description. */
function fields(f: FormData) {
  const localized = (k: string) => Object.fromEntries(LOCALES.map((l) => [l, text(f, `${k}.${l}`)]));
  return {
    title: localized('title'), description: localized('description'), url: text(f, 'url'),
    required: f.get('required') === 'on', dueOn: text(f, 'dueOn') || null,
  };
}

const failure = (status: number) => (status === 400 ? 'invalid' : status === 403 ? 'forbidden' : 'unavailable');

export async function createCourse(formData: FormData) {
  const { org, programId, page } = context(formData);
  const body = CreateCourseInput.safeParse(fields(formData));
  if (!body.success) redirect(`${page}?error=invalid&at=add#add`);
  const res = await api(`/o/${org}/programs/${programId}/courses`, { method: 'POST', body: body.data });
  redirect(res.status === 201 ? `${page}?ok=created` : `${page}?error=${failure(res.status)}&at=add#add`);
}

export async function updateCourse(formData: FormData) {
  const { org, page } = context(formData);
  const id = text(formData, 'courseId');
  const body = UpdateCourseInput.safeParse(fields(formData));
  if (!UUID.test(id) || !body.success) redirect(`${page}?error=invalid&at=${id}#c-${id}`);
  const res = await api(`/o/${org}/courses/${id}`, { method: 'PATCH', body: body.data });
  redirect(res.status === 200 ? `${page}?ok=updated&at=${id}#c-${id}` : `${page}?error=${failure(res.status)}&at=${id}#c-${id}`);
}

export async function archiveCourse(formData: FormData) {
  const { org, page } = context(formData);
  const id = text(formData, 'courseId');
  const archived = text(formData, 'archived') === 'true';
  if (!UUID.test(id)) redirect(page);
  const res = await api(`/o/${org}/courses/${id}`, { method: 'PATCH', body: { archived } });
  redirect(res.status === 200 ? `${page}?ok=${archived ? 'archived' : 'restored'}&at=${id}#c-${id}` : `${page}?error=${failure(res.status)}&at=${id}#c-${id}`);
}
