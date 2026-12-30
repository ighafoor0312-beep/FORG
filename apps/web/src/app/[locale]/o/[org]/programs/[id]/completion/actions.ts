'use server';

import { redirect } from 'next/navigation';
import { CompleteInput, OrgSlug, RevokeCertificateInput, UpdateProgramInput } from '@foroz/contracts';
import { api, type ApiResult } from '@/lib/api';
import { toLatinDigits } from '@/lib/digits';
import { isLocale, routing } from '@/i18n/routing';
import { COMPLETION_ERRORS, type CompletionError } from './codes';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (f: FormData, k: string) => String(f.get(k) ?? '').trim();

function context(f: FormData) {
  const locale = isLocale(text(f, 'locale')) ? text(f, 'locale') : routing.defaultLocale;
  const org = OrgSlug.safeParse(text(f, 'org'));
  const programId = text(f, 'programId');
  if (!org.success || !UUID.test(programId)) redirect(`/${locale}`);
  return { org: org.data, programId, page: `/${locale}/o/${org.data}/programs/${programId}/completion` };
}

function errorOf(res: ApiResult<unknown>): CompletionError {
  const code = (res.data as { code?: string } | null)?.code;
  if (COMPLETION_ERRORS.includes(code as CompletionError)) return code as CompletionError;
  return res.status === 400 ? 'invalid' : res.status === 403 ? 'forbidden' : 'unavailable';
}

/** Where to come back to: the row the form was in. */
const at = (page: string, id: string, q: string) => `${page}?${q}&at=${id}#p-${id}`;

export async function saveRules(formData: FormData) {
  const { org, programId, page } = context(formData);
  const percent = toLatinDigits(text(formData, 'minAttendancePercent'));
  const body = UpdateProgramInput.safeParse({
    minAttendancePercent: percent === '' ? null : Number(percent), requireCourses: formData.get('requireCourses') === 'on',
    certificateSignerName: text(formData, 'certificateSignerName'), certificateSignerTitle: text(formData, 'certificateSignerTitle'),
  });
  if (!body.success) redirect(`${page}?error=invalid&at=rules#rules`);
  const res = await api(`/o/${org}/programs/${programId}`, { method: 'PATCH', body: body.data });
  redirect(res.status === 200 ? `${page}?ok=rules&at=rules#rules` : `${page}?error=${errorOf(res)}&at=rules#rules`);
}

export async function decide(formData: FormData) {
  const { org, page } = context(formData);
  const id = text(formData, 'enrollmentId');
  const body = CompleteInput.safeParse({ outcome: text(formData, 'outcome'), note: text(formData, 'note') });
  if (!UUID.test(id) || !body.success) redirect(at(page, id, 'error=invalid'));
  const res = await api(`/o/${org}/enrollments/${id}/complete`, { method: 'POST', body: body.data });
  redirect(res.status === 200 ? at(page, id, `ok=${body.data.outcome}`) : at(page, id, `error=${errorOf(res)}`));
}

export async function revoke(formData: FormData) {
  const { org, page } = context(formData);
  const id = text(formData, 'enrollmentId');
  const certificateId = text(formData, 'certificateId');
  const body = RevokeCertificateInput.safeParse({ reason: text(formData, 'reason') });
  if (!UUID.test(certificateId)) redirect(page);
  if (!body.success) redirect(at(page, id, 'error=reason_needed'));
  const res = await api(`/o/${org}/certificates/${certificateId}/revoke`, { method: 'POST', body: body.data });
  redirect(res.status === 200 ? at(page, id, 'ok=revoked') : at(page, id, `error=${errorOf(res)}`));
}

export async function reissue(formData: FormData) {
  const { org, page } = context(formData);
  const id = text(formData, 'enrollmentId');
  if (!UUID.test(id)) redirect(page);
  const res = await api(`/o/${org}/enrollments/${id}/certificate`, { method: 'POST' });
  redirect(res.status === 201 ? at(page, id, 'ok=reissued') : at(page, id, `error=${errorOf(res)}`));
}
