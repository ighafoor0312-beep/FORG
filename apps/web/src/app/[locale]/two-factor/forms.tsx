'use client';

import { useActionState } from 'react';
import { confirmSetup, newRecoveryCodes, startSetup, verifySecondFactor, type SetupState, type TwoFactorError, type VerifyState } from './actions';

export interface TwoFactorLabels {
  start: string; scan: string; manual: string; code: string; codeHint: string; confirm: string; pending: string;
  codesTitle: string; codesIntro: string; codesDone: string; verify: string; recoveryHint: string; regenerate: string;
  triesLeft: Record<number, string>; errors: Record<TwoFactorError, string>;
}

const input = 'block w-40 rounded-md border border-slate-300 bg-white px-3 py-2 text-center font-mono text-lg tracking-widest';
const button = 'rounded-md bg-blue-700 px-4 py-2 font-semibold text-white hover:bg-blue-800 disabled:opacity-60';

function Hidden({ locale, next }: { locale: string; next?: string | null }) {
  return (
    <>
      <input type="hidden" name="locale" value={locale} />
      {next && <input type="hidden" name="next" value={next} />}
    </>
  );
}

function RecoveryCodes({ codes, labels, next, locale }: { codes: string[]; labels: TwoFactorLabels; next?: string | null; locale: string }) {
  return (
    <div className="space-y-3 rounded-lg border border-amber-300 bg-amber-50 p-5">
      <h2 className="font-semibold">{labels.codesTitle}</h2>
      <p className="text-sm text-slate-800">{labels.codesIntro}</p>
      <ol dir="ltr" className="grid grid-cols-2 gap-x-6 gap-y-1 font-mono text-base">
        {codes.map((c) => <li key={c}>{c}</li>)}
      </ol>
      <a href={`/${locale}${next ?? ''}`} className={`inline-block ${button}`}>{labels.codesDone}</a>
    </div>
  );
}

function CodeField({ labels, error, id }: { labels: TwoFactorLabels; error?: string; id: string }) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-medium">{labels.code}</label>
      <input id={id} name="code" required autoComplete="one-time-code" inputMode="numeric" dir="ltr" maxLength={20}
        aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : `${id}-hint`} className={input} />
      <p id={`${id}-hint`} className="text-xs text-slate-600">{labels.codeHint}</p>
      {error && <p id={`${id}-error`} role="alert" className="text-sm text-red-700">{error}</p>}
    </div>
  );
}

export function SetupFlow({ locale, next, labels }: { locale: string; next?: string | null; labels: TwoFactorLabels }) {
  const [started, start, starting] = useActionState<SetupState, FormData>(startSetup, {});
  const [confirmed, confirm, confirming] = useActionState<SetupState, FormData>(confirmSetup, {});
  if (confirmed.recoveryCodes) return <RecoveryCodes codes={confirmed.recoveryCodes} labels={labels} next={next} locale={locale} />;
  if (!started.secret) {
    return (
      <form action={start} className="space-y-2">
        <Hidden locale={locale} next={next} />
        {started.error && <p role="alert" className="text-sm text-red-700">{labels.errors[started.error]}</p>}
        <button className={button} disabled={starting}>{starting ? labels.pending : labels.start}</button>
      </form>
    );
  }
  return (
    <form action={confirm} className="space-y-4">
      <Hidden locale={locale} next={next} />
      <p>{labels.scan}</p>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={started.qr} alt="" width={200} height={200} className="rounded border border-slate-200 bg-white" />
      <p className="text-sm text-slate-700">{labels.manual}</p>
      <p dir="ltr" className="font-mono text-sm tracking-wider break-all">{started.secret!.match(/.{1,4}/g)!.join(' ')}</p>
      <CodeField id="setup-code" labels={labels} error={confirmed.error ? labels.errors[confirmed.error] : undefined} />
      <button className={button} disabled={confirming}>{confirming ? labels.pending : labels.confirm}</button>
    </form>
  );
}

export function VerifyForm({ locale, next, labels }: { locale: string; next?: string | null; labels: TwoFactorLabels }) {
  const [state, action, pending] = useActionState<VerifyState, FormData>(verifySecondFactor, {});
  const error = state.error
    ? `${labels.errors[state.error]}${state.triesLeft ? ` ${labels.triesLeft[state.triesLeft] ?? ''}` : ''}`
    : undefined;
  return (
    <form action={action} className="space-y-4">
      <Hidden locale={locale} next={next} />
      <CodeField id="verify-code" labels={{ ...labels, codeHint: labels.recoveryHint }} error={error} />
      <button className={button} disabled={pending}>{pending ? labels.pending : labels.verify}</button>
    </form>
  );
}

export function RegenerateCodes({ locale, labels }: { locale: string; labels: TwoFactorLabels }) {
  const [state, action, pending] = useActionState<SetupState, FormData>(newRecoveryCodes, {});
  if (state.recoveryCodes) return <RecoveryCodes codes={state.recoveryCodes} labels={labels} locale={locale} next="/me" />;
  return (
    <form action={action}>
      <Hidden locale={locale} />
      {state.error && <p role="alert" className="text-sm text-red-700">{labels.errors[state.error]}</p>}
      <button className="rounded-md border border-slate-300 bg-white px-4 py-2 hover:bg-slate-100" disabled={pending}>{labels.regenerate}</button>
    </form>
  );
}
