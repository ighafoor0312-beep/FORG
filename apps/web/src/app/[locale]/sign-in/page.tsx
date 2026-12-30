import { cookies } from 'next/headers';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { SIGNIN_EMAIL_COOKIE } from '@/lib/session-cookie';
import { safeNext, useDifferentEmail, type SignInError } from './actions';
import { CodeForm, EmailForm, type FormLabels } from './forms';

export default async function SignInPage({ params, searchParams }: PageProps<'/[locale]/sign-in'>) {
  const { locale } = await params;
  const next = await safeNext((await searchParams).next);
  // People arriving from an application form are applicants, not staff "signing in".
  const applying = next?.startsWith('/p/') ?? false;
  setRequestLocale(locale);
  const t = await getTranslations('SignIn');
  const pendingEmail = (await cookies()).get(SIGNIN_EMAIL_COOKIE)?.value;

  const errors = Object.fromEntries(
    (['invalid_email', 'invalid_code', 'rate_limited', 'unavailable'] as SignInError[]).map((k) => [k, t(`errors.${k}`)]),
  ) as Record<SignInError, string>;
  const labels = (field: string, submit: string, pending: string): FormLabels => ({ field, submit, pending, errors });

  return (
    <section className="mx-auto max-w-sm rounded-lg border border-slate-200 bg-white p-6 shadow-sm">
      <h1 className="mb-2 text-2xl font-bold">{applying ? t('applyTitle') : t('title')}</h1>
      {!pendingEmail ? (
        <>
          <p className="mb-6 text-slate-600">{applying ? t('applyIntro') : t('intro')}</p>
          <EmailForm locale={locale} next={next} labels={labels(t('email'), t('sendCode'), t('sending'))} />
        </>
      ) : (
        <>
          <p className="mb-6 text-slate-600">
            {t.rich('codeSentTo', {
              address: pendingEmail,
              email: (chunks) => <bdi dir="ltr" className="font-medium text-slate-900">{chunks}</bdi>,
            })}
          </p>
          <CodeForm locale={locale} next={next} labels={labels(t('code'), t('verify'), t('verifying'))} />
          <form action={useDifferentEmail} className="mt-4 text-center">
            <input type="hidden" name="locale" value={locale} />
            {next && <input type="hidden" name="next" value={next} />}
            <button className="text-sm text-blue-700 underline">{t('useDifferentEmail')}</button>
          </form>
        </>
      )}
    </section>
  );
}
