'use server';

import { redirect } from 'next/navigation';
import { renderSVG } from 'uqr';
import type { RecoveryCodesView, SecondFactorSetup } from '@foroz/contracts';
import { api } from '@/lib/api';
import { toLatinDigits } from '@/lib/digits';
import { isLocale, routing } from '@/i18n/routing';
import { safeNext } from '../sign-in/actions';

export type TwoFactorError = 'invalid_code' | 'unavailable' | 'already_enrolled';
export interface SetupState { secret?: string; qr?: string; recoveryCodes?: string[]; error?: TwoFactorError }
export interface VerifyState { error?: TwoFactorError; triesLeft?: number }

const localeOf = (f: FormData) => (isLocale(String(f.get('locale'))) ? String(f.get('locale')) : routing.defaultLocale);
const codeOf = (f: FormData) => toLatinDigits(String(f.get('code') ?? '')).trim();

/** Step 1: a new secret, shown as a QR code (and as text, for typing in by hand). */
export async function startSetup(_prev: SetupState, formData: FormData): Promise<SetupState> {
  const res = await api<SecondFactorSetup>('/auth/second-factor/setup', { method: 'POST', busyOk: true });
  if (res.status === 401) redirect(`/${localeOf(formData)}/sign-in`);
  if (res.status === 409) return { error: 'already_enrolled' };
  if (res.status !== 200 || !res.data) return { error: 'unavailable' };
  const svg = renderSVG(res.data.uri, { border: 2 });
  return { secret: res.data.secret, qr: `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}` };
}

/** Step 2: a code from the app proves it works; the recovery codes come back once. */
export async function confirmSetup(prev: SetupState, formData: FormData): Promise<SetupState> {
  const res = await api<RecoveryCodesView>('/auth/second-factor/confirm', { method: 'POST', body: { code: codeOf(formData) }, busyOk: true });
  if (res.status === 401) redirect(`/${localeOf(formData)}/sign-in`);
  if (res.status === 200 && res.data) return { recoveryCodes: res.data.recoveryCodes };
  return { ...prev, error: res.status === 400 ? 'invalid_code' : 'unavailable' };
}

/** New recovery codes replace the old ones. */
export async function newRecoveryCodes(_prev: SetupState, formData: FormData): Promise<SetupState> {
  const res = await api<RecoveryCodesView>('/auth/second-factor/recovery-codes', { method: 'POST', busyOk: true });
  if (res.status === 401) redirect(`/${localeOf(formData)}/sign-in`);
  if (res.status === 200 && res.data) return { recoveryCodes: res.data.recoveryCodes };
  return { error: 'unavailable' };
}

/** Every new session: a code from the app, or a recovery code. */
export async function verifySecondFactor(_prev: VerifyState, formData: FormData): Promise<VerifyState> {
  const locale = localeOf(formData);
  const res = await api<{ code?: string; triesLeft?: number }>('/auth/second-factor/verify', {
    method: 'POST', body: { code: codeOf(formData) }, busyOk: true,
  });
  if (res.status === 401) redirect(`/${locale}/sign-in?ended=1`);
  if (res.status === 204) redirect(`/${locale}${(await safeNext(formData.get('next'))) ?? ''}`);
  if (res.status === 400) return { error: 'invalid_code', triesLeft: res.data?.triesLeft };
  return { error: 'unavailable' };
}
