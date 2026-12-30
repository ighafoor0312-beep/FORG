import { notFound, redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import type { SecondFactorStatus } from '@foroz/contracts';
import { isLocale } from '@/i18n/routing';
import { api } from '@/lib/api';
import { safeNext } from '../sign-in/actions';
import { RegenerateCodes, SetupFlow, VerifyForm, type TwoFactorLabels } from './forms';

/**
 * Two-factor sign-in (for roles that see many people's details): set up an
 * authenticator app, or enter a code from it once per session.
 */
export default async function TwoFactorPage({ params, searchParams }: PageProps<'/[locale]/two-factor'>) {
  const { locale } = await params;
  if (!isLocale(locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations('TwoFactor');
  const next = await safeNext((await searchParams).next);
  const res = await api<SecondFactorStatus>('/auth/second-factor');
  if (res.status === 401) redirect(`/${locale}/sign-in`);
  if (res.status !== 200 || !res.data) throw new Error('two-factor status unavailable');
  const s = res.data;
  const labels: TwoFactorLabels = {
    start: t('start'), scan: t('scan'), manual: t('manual'), code: t('code'), codeHint: t('codeHint'), confirm: t('confirm'),
    pending: t('pending'), codesTitle: t('codesTitle'), codesIntro: t('codesIntro'), codesDone: t('codesDone'), verify: t('verify'),
    recoveryHint: t('recoveryHint'), regenerate: t('regenerate'), triesLeft: Object.fromEntries([1, 2, 3, 4].map((n) => [n, t('triesLeft', { count: n })])),
    errors: { invalid_code: t('errors.invalid_code'), unavailable: t('errors.unavailable'), already_enrolled: t('errors.already_enrolled') },
  };

  return (
    <section className="max-w-xl space-y-5">
      <h1 className="text-2xl font-bold">{t('title')}</h1>
      {!s.enrolled ? (
        <>
          <p className="text-slate-700">{s.required ? t('setupRequired') : t('setupOptional')}</p>
          <ol className="list-decimal space-y-1 ps-6 text-sm text-slate-700 rtl:[list-style-type:persian]">
            <li>{t('step1')}</li><li>{t('step2')}</li><li>{t('step3')}</li>
          </ol>
          <SetupFlow locale={locale} next={next} labels={labels} />
        </>
      ) : !s.verified ? (
        <>
          <p className="text-slate-700">{t('verifyIntro')}</p>
          <VerifyForm locale={locale} next={next} labels={labels} />
        </>
      ) : (
        <>
          <p role="status" className="rounded-md border border-green-200 bg-green-50 p-3 text-green-900">{t('allSet')}</p>
          <p className="text-sm text-slate-700">{t('codesLeft', { count: s.recoveryCodesLeft })}</p>
          <RegenerateCodes locale={locale} labels={labels} />
          <a href={`/${locale}${next ?? ''}`} className="inline-block text-blue-700 underline">{t('continue')}</a>
        </>
      )}
    </section>
  );
}
