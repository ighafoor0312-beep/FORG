'use client';

import { useActionState } from 'react';
import type { ConsentPurpose, Locale } from '@foroz/contracts';
import { publishConsentText, type PublishState } from './actions';

export interface TextFormLabels {
  languages: Record<Locale, string>;
  publish: string;
  publishing: string;
  published: string;
  unchanged: string;
  hint: string;
  errors: Record<NonNullable<PublishState['error']>, string>;
}

const LOCALES: Locale[] = ['en', 'fa-AF', 'ps'];

/** One purpose's text in all three languages. Saving publishes a new version; older ones stay. */
export function TextForm({ org, locale, purpose, initial, labels }: {
  org: string; locale: string; purpose: ConsentPurpose; initial: Record<Locale, string>; labels: TextFormLabels;
}) {
  const [state, action, pending] = useActionState<PublishState, FormData>(publishConsentText, {});
  const values = (state.values ?? initial) as Record<Locale, string>;
  return (
    <form key={JSON.stringify(values)} action={action} className="space-y-3">
      <input type="hidden" name="org" value={org} />
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="purpose" value={purpose} />
      {LOCALES.map((l) => (
        <div key={l} className="space-y-1">
          <label htmlFor={`${purpose}-${l}`} className="block text-sm font-medium">{labels.languages[l]}</label>
          <textarea id={`${purpose}-${l}`} name={l} defaultValue={values[l]} rows={4} maxLength={4000} minLength={20} required
            lang={l} dir={l === 'en' ? 'ltr' : 'rtl'} className="block w-full rounded-md border border-slate-300 px-3 py-2 text-sm" />
        </div>
      ))}
      <p className="text-sm text-slate-600">{labels.hint}</p>
      <button type="submit" disabled={pending}
        className="rounded-md bg-blue-700 px-4 py-2 font-semibold text-white hover:bg-blue-800 disabled:opacity-60">
        {pending ? labels.publishing : labels.publish}
      </button>
      <p role="status" className="text-sm">
        {state.error ? <span className="text-red-700">{labels.errors[state.error]}</span>
          : state.ok ? <span className="text-green-800">{state.unchanged ? labels.unchanged : labels.published.replace('{version}', String(state.version))}</span>
          : null}
      </p>
    </form>
  );
}
