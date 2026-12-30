'use server';

import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { Email, VerifyCodeInput } from '@foroz/contracts';
import { api, cookieSecure, sessionMaxAge } from '@/lib/api';
import { SESSION_COOKIE, SIGNIN_EMAIL_COOKIE } from '@/lib/session-cookie';
import { isLocale, routing } from '@/i18n/routing';
import { toLatinDigits } from '@/lib/digits';

export type SignInError = 'invalid_email' | 'invalid_code' | 'rate_limited' | 'unavailable';
export interface SignInState {
  error?: SignInError;
}

const normalizeDigits = (value: string) => toLatinDigits(value.replace(/\s/g, ''));

/**
 * Where to go after signing in: a path inside this site, without the locale, such as
 * /p/foroz/<id>/apply or /me/certificates/<code>. Anything else is ignored so the link cannot send people elsewhere.
 */
export const safeNext = async (value: unknown): Promise<string | null> =>
  typeof value === 'string' && /^\/(me|(p|o|me)\/[A-Za-z0-9_\-/]{1,200})$/.test(value) && !value.includes('//') ? value : null;

const nextQuery = (next: string | null) => (next ? `?next=${encodeURIComponent(next)}` : '');

const localeFrom = (formData: FormData) => {
  const value = String(formData.get('locale') ?? '');
  return isLocale(value) ? value : routing.defaultLocale;
};

/** Step 1: ask the API to email a code, remember the address, show step 2. */
export async function requestCode(_prev: SignInState, formData: FormData): Promise<SignInState> {
  const locale = localeFrom(formData);
  const email = Email.safeParse(formData.get('email'));
  if (!email.success) return { error: 'invalid_email' };

  const res = await api('/auth/code', { method: 'POST', body: { email: email.data, locale }, busyOk: true });
  if (res.status === 429) return { error: 'rate_limited' };
  if (res.status !== 202) return { error: 'unavailable' };

  (await cookies()).set(SIGNIN_EMAIL_COOKIE, email.data, {
    httpOnly: true, secure: cookieSecure(), sameSite: 'lax', path: '/', maxAge: 15 * 60,
  });
  redirect(`/${locale}/sign-in${nextQuery(await safeNext(formData.get('next')))}`);
}

/** Step 2: check the code, then store the API's session token in our own HttpOnly cookie. */
export async function verifyCode(_prev: SignInState, formData: FormData): Promise<SignInState> {
  const locale = localeFrom(formData);
  const store = await cookies();
  const parsed = VerifyCodeInput.safeParse({
    email: store.get(SIGNIN_EMAIL_COOKIE)?.value,
    code: normalizeDigits(String(formData.get('code') ?? '')),
  });
  if (!parsed.success) return { error: 'invalid_code' };

  const res = await api('/auth/verify', { method: 'POST', body: parsed.data, busyOk: true });
  if (res.status === 429) return { error: 'rate_limited' };
  if (res.status === 400) return { error: 'invalid_code' };
  const token = res.setCookies.map((c) => c.match(new RegExp(`^${SESSION_COOKIE}=([^;]+)`))?.[1]).find(Boolean);
  if (res.status !== 200 || !token) return { error: 'unavailable' };

  store.set(SESSION_COOKIE, token, {
    httpOnly: true, secure: cookieSecure(), sameSite: 'lax', path: '/', maxAge: sessionMaxAge(),
  });
  store.delete(SIGNIN_EMAIL_COOKIE);
  redirect(`/${locale}${(await safeNext(formData.get('next'))) ?? ''}`);
}

export async function useDifferentEmail(formData: FormData) {
  (await cookies()).delete(SIGNIN_EMAIL_COOKIE);
  redirect(`/${localeFrom(formData)}/sign-in${nextQuery(await safeNext(formData.get('next')))}`);
}

export async function signOut(formData: FormData) {
  await api('/auth/logout', { method: 'POST' });
  (await cookies()).delete(SESSION_COOKIE);
  redirect(`/${localeFrom(formData)}/sign-in`);
}
