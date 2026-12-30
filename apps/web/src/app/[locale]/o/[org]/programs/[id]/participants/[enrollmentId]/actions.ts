'use server';

import { redirect } from 'next/navigation';
import { OrgSlug, ProgressInput, ReviewProgressInput } from '@foroz/contracts';
import { api, type ApiResult } from '@/lib/api';
import { toLatinDigits } from '@/lib/digits';
import { isLocale, routing } from '@/i18n/routing';
import { PROGRESS_ERRORS, type ProgressError } from './codes';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (f: FormData, k: string) => String(f.get(k) ?? '').trim();

function context(f: FormData) {
  const locale = isLocale(text(f, 'locale')) ? text(f, 'locale') : routing.defaultLocale;
  const org = OrgSlug.safeParse(text(f, 'org'));
  const programId = text(f, 'programId');
  const enrollmentId = text(f, 'enrollmentId');
  if (!org.success || !UUID.test(programId) || !UUID.test(enrollmentId)) redirect(`/${locale}`);
  const from = text(f, 'from');
  return {
    org: org.data, enrollmentId,
    page: `/${locale}/o/${org.data}/programs/${programId}/participants/${enrollmentId}${UUID.test(from) ? `?from=${from}&` : '?'}`,
  };
}

function errorOf(res: ApiResult<unknown>): ProgressError {
  const code = (res.data as { code?: string } | null)?.code;
  if (res.status === 400) return 'invalid';
  if (res.status === 403) return 'forbidden';
  if (res.status === 409 && PROGRESS_ERRORS.includes(code as ProgressError)) return code as ProgressError;
  return 'unavailable';
}

export async function recordProgress(formData: FormData) {
  const { org, enrollmentId, page } = context(formData);
  const percent = toLatinDigits(text(formData, 'percent'));
  const body = ProgressInput.safeParse({
    courseId: text(formData, 'courseId'), status: text(formData, 'status'),
    percent: percent === '' ? null : Number(percent), note: text(formData, 'note'), evidenceUrl: text(formData, 'evidenceUrl'),
  });
  if (!body.success) redirect(`${page}error=invalid#record`);
  const res = await api(`/o/${org}/enrollments/${enrollmentId}/progress`, { method: 'POST', body: body.data });
  redirect(res.status === 201 ? `${page}ok=recorded` : `${page}error=${errorOf(res)}#record`);
}

export async function reviewProgress(formData: FormData) {
  const { org, page } = context(formData);
  const recordId = text(formData, 'recordId');
  const body = ReviewProgressInput.safeParse({ decision: text(formData, 'decision'), note: text(formData, 'note') });
  if (!UUID.test(recordId) || !body.success) redirect(`${page}error=${text(formData, "decision") === "rejected" ? "note_needed" : "invalid"}&at=${recordId}#r-${recordId}`);
  const res = await api(`/o/${org}/progress/${recordId}/review`, { method: 'POST', body: body.data });
  redirect(res.status === 200 ? `${page}ok=${body.data.decision}` : `${page}error=${errorOf(res)}&at=${recordId}#r-${recordId}`);
}
