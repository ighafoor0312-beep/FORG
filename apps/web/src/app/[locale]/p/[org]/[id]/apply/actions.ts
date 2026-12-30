'use server';

import { redirect } from 'next/navigation';
import { ConsentPurpose, OrgSlug, ProgressInput, type ApplicationFieldErrors, type Answers } from '@foroz/contracts';
import { isLocale, routing } from '@/i18n/routing';
import { api } from '@/lib/api';
import { toLatinDigits } from '@/lib/digits';

export interface ApplyValues {
  fullName: string;
  phone: string;
  answers: Answers;
  /** Which consent boxes were ticked. */
  agreed: { processing: boolean; followup: boolean };
}

export interface ApplyState {
  /** What the person typed, so the form shows it again after React resets it. */
  values?: ApplyValues;
  saved?: boolean;
  error?: 'fix' | 'closed' | 'already_submitted' | 'form_changed' | 'unavailable';
  fields?: ApplicationFieldErrors;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Text questions are named q:<id>, multiple-choice ones m:<id> (several values). */
function readValues(formData: FormData): ApplyValues {
  const answers: Answers = {};
  for (const key of new Set(formData.keys())) {
    if (key.startsWith('q:')) answers[key.slice(2)] = toLatinDigitsIfNumeric(String(formData.get(key) ?? ''));
    if (key.startsWith('m:')) answers[key.slice(2)] = formData.getAll(key).map(String).filter(Boolean);
  }
  return {
    fullName: String(formData.get('fullName') ?? '').trim(),
    phone: toLatinDigits(String(formData.get('phone') ?? '')).trim(),
    answers,
    agreed: {
      processing: formData.get('consent:application_processing') === 'on',
      followup: formData.get('consent:impact_followup') === 'on',
    },
  };
}

/** Only answers made of digits (numbers, dates) are converted; words stay as written. */
const toLatinDigitsIfNumeric = (v: string) => {
  const latin = toLatinDigits(v).replace(/٫/g, '.');
  return /^[\d\s.,\-/]+$/.test(latin) ? latin.trim() : v;
};

export async function applyAction(_prev: ApplyState, formData: FormData): Promise<ApplyState> {
  const locale = isLocale(String(formData.get('locale'))) ? String(formData.get('locale')) : routing.defaultLocale;
  const org = OrgSlug.safeParse(formData.get('org'));
  const programId = String(formData.get('programId') ?? '');
  const values = readValues(formData);
  if (!org.success || !UUID.test(programId)) return { values, error: 'unavailable' };

  const submit = formData.get('intent') === 'submit';
  const path = `/public/o/${org.data}/programs/${programId}/application`;
  const textId = (purpose: string, ticked: boolean) => {
    const v = String(formData.get(`consentText:${purpose}`) ?? '');
    return ticked && UUID.test(v) ? v : null;
  };
  const { agreed, ...rest } = values;
  const body = {
    ...rest, formVersion: Number(formData.get('formVersion') ?? 0), locale,
    consents: {
      application_processing: textId('application_processing', agreed.processing),
      impact_followup: textId('impact_followup', agreed.followup),
    },
  };
  const res = await api<{ fields?: ApplicationFieldErrors; code?: string }>(submit ? `${path}/submit` : path, {
    method: submit ? 'POST' : 'PUT',
    body,
  });

  const here = `/${locale}/p/${org.data}/${programId}/apply`;
  if (res.status === 401) redirect(`/${locale}/sign-in?next=${encodeURIComponent(here.slice(locale.length + 1))}`);
  if (res.status === 200 && submit) redirect(here);
  if (res.status === 200) return { values, saved: true, fields: res.data?.fields ?? {} };
  if (res.status === 400) return { values, error: 'fix', fields: res.data?.fields ?? {} };
  if (res.status === 409) {
    const code = res.data?.code;
    if (code === 'form_changed') redirect(`${here}?changed=1`);
    // The organization published new consent wording: show it before asking again.
    if (code === 'consent_changed') redirect(`${here}?consent=changed`);
    if (code === 'closed' || code === 'already_submitted') return { values, error: code };
  }
  return { values, error: 'unavailable' };
}

/** Accept or decline an offer: a plain form post, so it works before JavaScript loads. */
export async function respondToOffer(formData: FormData) {
  const locale = isLocale(String(formData.get('locale'))) ? String(formData.get('locale')) : routing.defaultLocale;
  const org = OrgSlug.safeParse(formData.get('org'));
  const programId = String(formData.get('programId') ?? '');
  const answer = formData.get('answer') === 'accept' ? 'accept' : 'decline';
  if (!org.success || !UUID.test(programId)) redirect(`/${locale}`);
  const here = `/${locale}/p/${org.data}/${programId}/apply`;
  const consentTextId = String(formData.get('consentTextId') ?? '');
  if (answer === 'accept' && formData.get('consent') !== 'on') redirect(`${here}?offer=consent`);
  const res = await api<{ code?: string }>(`/public/o/${org.data}/programs/${programId}/application/offer/${answer}`, {
    method: 'POST', body: answer === 'accept' ? { consentTextId, locale } : {},
  });
  if (res.status === 401) redirect(`/${locale}/sign-in?next=${encodeURIComponent(here.slice(locale.length + 1))}`);
  if (res.status === 409 && res.data?.code === 'consent_changed') redirect(`${here}?consent=changed`);
  redirect(res.status === 200 ? here : `${here}?offer=failed`);
}

/** Opting in to, or withdrawing, one consent. Withdrawing needs the confirmation box ticked. */
export async function changeConsent(formData: FormData) {
  const locale = isLocale(String(formData.get('locale'))) ? String(formData.get('locale')) : routing.defaultLocale;
  const org = OrgSlug.safeParse(formData.get('org'));
  const programId = String(formData.get('programId') ?? '');
  const purpose = ConsentPurpose.safeParse(formData.get('purpose'));
  if (!org.success || !UUID.test(programId) || !purpose.success) redirect(`/${locale}`);
  const here = `/${locale}/p/${org.data}/${programId}/apply`;
  const withdraw = formData.get('action') === 'withdraw';
  if (withdraw && formData.get('confirm') !== 'on') redirect(`${here}?privacy=confirm#privacy`);
  const base = `/public/o/${org.data}/programs/${programId}/application/consents/${purpose.data}`;
  const res = await api<{ code?: string }>(withdraw ? `${base}/withdraw` : base, {
    method: 'POST', body: withdraw ? {} : { textId: String(formData.get('textId') ?? ''), locale },
  });
  if (res.status === 401) redirect(`/${locale}/sign-in?next=${encodeURIComponent(here.slice(locale.length + 1))}`);
  if (res.status === 409 && res.data?.code === 'consent_changed') redirect(`${here}?consent=changed#privacy`);
  redirect(res.status === 200 ? `${here}?privacy=saved#privacy` : `${here}?privacy=failed#privacy`);
}

/** A participant's own progress update on one course; it counts once staff verify it. */
export async function submitProgress(formData: FormData) {
  const locale = isLocale(String(formData.get('locale'))) ? String(formData.get('locale')) : routing.defaultLocale;
  const org = OrgSlug.safeParse(formData.get('org'));
  const programId = String(formData.get('programId') ?? '');
  if (!org.success || !UUID.test(programId)) redirect(`/${locale}`);
  const here = `/${locale}/p/${org.data}/${programId}/apply`;
  const courseId = String(formData.get('courseId') ?? '');
  const percentText = toLatinDigits(String(formData.get('percent') ?? '')).trim();
  const body = ProgressInput.safeParse({
    courseId,
    status: String(formData.get('status') ?? ''),
    percent: percentText === '' ? null : Number(percentText),
    note: String(formData.get('note') ?? ''),
    evidenceUrl: String(formData.get('evidenceUrl') ?? '').trim(),
  });
  const back = (code: string) => `${here}?progress=${code}&course=${encodeURIComponent(courseId)}#courses`;
  if (!body.success || body.data.status === 'not_started') redirect(back('invalid'));
  const res = await api<{ code?: string }>(`/public/o/${org.data}/programs/${programId}/progress`, { method: 'POST', body: body.data });
  if (res.status === 401) redirect(`/${locale}/sign-in?next=${encodeURIComponent(here.slice(locale.length + 1))}`);
  if (res.status === 201) redirect(back('sent'));
  redirect(back(res.status === 409 && res.data?.code === 'pending' ? 'pending' : res.status === 400 ? 'invalid' : 'failed'));
}
