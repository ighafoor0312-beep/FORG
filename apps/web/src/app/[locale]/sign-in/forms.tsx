'use client';

import { useActionState } from 'react';
import { requestCode, verifyCode, type SignInError, type SignInState } from './actions';

export interface FormLabels {
  field: string;
  submit: string;
  pending: string;
  errors: Record<SignInError, string>;
}

const input =
  'block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-base shadow-sm focus:border-blue-700 focus:outline-none';
const button =
  'w-full rounded-md bg-blue-700 px-4 py-2.5 font-semibold text-white hover:bg-blue-800 disabled:opacity-60';

function ErrorText({ id, error, labels }: { id: string; error?: SignInError; labels: FormLabels }) {
  if (!error) return null;
  return (
    <p id={id} role="alert" className="text-sm text-red-700">
      {labels.errors[error]}
    </p>
  );
}

export function EmailForm({ locale, next, labels }: { locale: string; next?: string | null; labels: FormLabels }) {
  const [state, action, pending] = useActionState<SignInState, FormData>(requestCode, {});
  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="locale" value={locale} />
      {next && <input type="hidden" name="next" value={next} />}
      <div className="space-y-1">
        <label htmlFor="email" className="block text-sm font-medium">{labels.field}</label>
        {/* Email addresses are always left-to-right, even on RTL pages. */}
        <input
          id="email" name="email" type="email" required autoComplete="email" inputMode="email" dir="ltr"
          aria-invalid={state.error ? true : undefined}
          aria-describedby={state.error ? 'email-error' : undefined}
          className={input}
        />
      </div>
      <ErrorText id="email-error" error={state.error} labels={labels} />
      <button type="submit" disabled={pending} className={button}>{pending ? labels.pending : labels.submit}</button>
    </form>
  );
}

export function CodeForm({ locale, next, labels }: { locale: string; next?: string | null; labels: FormLabels }) {
  const [state, action, pending] = useActionState<SignInState, FormData>(verifyCode, {});
  return (
    <form action={action} className="space-y-4" noValidate>
      <input type="hidden" name="locale" value={locale} />
      {next && <input type="hidden" name="next" value={next} />}
      <div className="space-y-1">
        <label htmlFor="code" className="block text-sm font-medium">{labels.field}</label>
        <input
          id="code" name="code" required autoComplete="one-time-code" inputMode="numeric" maxLength={8} dir="ltr"
          aria-invalid={state.error ? true : undefined}
          aria-describedby={state.error ? 'code-error' : undefined}
          className={`${input} text-center text-2xl tracking-[0.5em]`}
        />
      </div>
      <ErrorText id="code-error" error={state.error} labels={labels} />
      <button type="submit" disabled={pending} className={button}>{pending ? labels.pending : labels.submit}</button>
    </form>
  );
}
