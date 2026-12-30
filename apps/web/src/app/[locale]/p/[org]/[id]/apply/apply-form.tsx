'use client';

import { useActionState } from 'react';
import { pickText, type AnswerError, type Answers, type FormQuestion } from '@foroz/contracts';
import { applyAction, type ApplyState } from './actions';

export interface ApplyLabels {
  fullName: string;
  fullNameHint: string;
  phone: string;
  phoneHint: string;
  optional: string;
  whyRequired: string;
  saveDraft: string;
  submit: string;
  submitHint: string;
  working: string;
  saved: string;
  answerErrors: Record<AnswerError, string>;
  nameRequired: string;
  phoneInvalid: string;
  errors: Record<NonNullable<ApplyState['error']>, string>;
  consentTitle: string;
  consentIntro: string;
  agreeProcessing: string;
  agreeFollowup: string;
  consentRequired: string;
}

export interface ConsentText { id: string; text: string }

const input = 'block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-base focus:border-blue-700 focus:outline-none';

/**
 * The application form. It works before JavaScript loads (a plain form post), which
 * matters on slow phones: the server action saves or submits, and answers survive.
 */
export function ApplyForm({
  org, programId, locale, formVersion, questions, initial, labels, consent,
}: {
  org: string; programId: string; locale: string; formVersion: number; questions: FormQuestion[];
  initial: { fullName: string; phone: string; answers: Answers }; labels: ApplyLabels;
  consent: { processing: ConsentText; followup: ConsentText };
}) {
  const [state, action, pending] = useActionState<ApplyState, FormData>(applyAction, {});
  const values = state.values ?? { ...initial, agreed: { processing: false, followup: false } };
  const errorFor = (id: string) => state.fields?.answers?.[id];
  // A new key after each result makes inputs pick up the values the server saw.
  const formKey = JSON.stringify(values);

  return (
    <form key={formKey} action={action} className="space-y-6" noValidate>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="org" value={org} />
      <input type="hidden" name="programId" value={programId} />
      <input type="hidden" name="formVersion" value={formVersion} />

      <div className="space-y-5 rounded-lg border border-slate-200 bg-white p-5">
        <div className="space-y-1">
          <label htmlFor="fullName" className="block font-medium">{labels.fullName}</label>
          <p id="fullName-hint" className="text-sm text-slate-600">{labels.fullNameHint}</p>
          <input id="fullName" name="fullName" defaultValue={values.fullName} autoComplete="name" maxLength={120} dir="auto"
            aria-describedby={state.fields?.fullName ? 'fullName-hint fullName-error' : 'fullName-hint'}
            aria-invalid={state.fields?.fullName ? true : undefined} className={input} />
          {state.fields?.fullName && <p id="fullName-error" className="text-sm text-red-700">{labels.nameRequired}</p>}
        </div>
        <div className="space-y-1">
          <label htmlFor="phone" className="block font-medium">
            {labels.phone} <span className="text-sm font-normal text-slate-500">({labels.optional})</span>
          </label>
          <p id="phone-hint" className="text-sm text-slate-600">{labels.phoneHint}</p>
          {/* Phone numbers read left to right in every language. */}
          <input id="phone" name="phone" type="tel" defaultValue={values.phone} autoComplete="tel" maxLength={30} dir="ltr"
            aria-describedby="phone-hint" aria-invalid={state.fields?.phone ? true : undefined} className={`${input} max-w-xs`} />
          {state.fields?.phone && <p className="text-sm text-red-700">{labels.phoneInvalid}</p>}
        </div>
      </div>

      {questions.length > 0 && (
        <div className="space-y-6 rounded-lg border border-slate-200 bg-white p-5">
          {questions.map((q) => <Question key={q.id} q={q} locale={locale} value={values.answers[q.id]} error={errorFor(q.id)} labels={labels} />)}
        </div>
      )}

      {/* Consent is asked for in full words, never pre-ticked, and the optional one says so. */}
      <fieldset className="space-y-4 rounded-lg border border-slate-200 bg-white p-5"
        aria-describedby={state.fields?.consent ? 'consent-error' : undefined}>
        <legend className="px-1 text-lg font-semibold">{labels.consentTitle}</legend>
        <p className="text-sm text-slate-600">{labels.consentIntro}</p>
        <input type="hidden" name="consentText:application_processing" value={consent.processing.id} />
        <input type="hidden" name="consentText:impact_followup" value={consent.followup.id} />
        <div className="space-y-2">
          <p id="consent-processing-text" className="whitespace-pre-line rounded-md bg-slate-50 p-3 text-sm">{consent.processing.text}</p>
          <label className="flex items-start gap-2 font-medium">
            <input type="checkbox" name="consent:application_processing" defaultChecked={values.agreed.processing}
              aria-describedby="consent-processing-text" aria-invalid={state.fields?.consent ? true : undefined} className="mt-1 h-4 w-4" />
            {labels.agreeProcessing}
          </label>
          {state.fields?.consent && <p id="consent-error" className="text-sm text-red-700">{labels.consentRequired}</p>}
        </div>
        <div className="space-y-2">
          <p id="consent-followup-text" className="whitespace-pre-line rounded-md bg-slate-50 p-3 text-sm">{consent.followup.text}</p>
          <label className="flex items-start gap-2">
            <input type="checkbox" name="consent:impact_followup" defaultChecked={values.agreed.followup}
              aria-describedby="consent-followup-text" className="mt-1 h-4 w-4" />
            {labels.agreeFollowup} <span className="text-sm text-slate-500">({labels.optional})</span>
          </label>
        </div>
      </fieldset>

      <div className="space-y-3">
        <p role="status" className="text-sm">
          {state.error ? <span className="text-red-700">{labels.errors[state.error]}</span>
            : state.saved ? <span className="text-green-800">{labels.saved}</span> : null}
        </p>
        <p className="text-sm text-slate-600">{labels.submitHint}</p>
        <div className="flex flex-wrap gap-3">
          <button type="submit" name="intent" value="submit" disabled={pending}
            className="rounded-md bg-blue-700 px-5 py-3 font-semibold text-white hover:bg-blue-800 disabled:opacity-60">
            {pending ? labels.working : labels.submit}
          </button>
          <button type="submit" name="intent" value="save" disabled={pending}
            className="rounded-md border border-slate-300 bg-white px-5 py-3 font-medium hover:bg-slate-100 disabled:opacity-60">
            {labels.saveDraft}
          </button>
        </div>
      </div>
    </form>
  );
}

function Question({ q, locale, value, error, labels }: {
  q: FormQuestion; locale: string; value: string | string[] | undefined; error?: AnswerError; labels: ApplyLabels;
}) {
  const id = `q-${q.id}`;
  const help = pickText(q.help, locale);
  const reason = q.demographic && q.required ? pickText(q.requiredReason, locale) : '';
  const describedBy = [help && `${id}-help`, reason && `${id}-reason`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;
  const title = (
    <>
      <bdi>{pickText(q.label, locale)}</bdi>
      {!q.required && <span className="ms-2 text-sm font-normal text-slate-500">({labels.optional})</span>}
    </>
  );
  const notes = (
    <>
      {help && <p id={`${id}-help`} dir="auto" className="text-sm text-slate-600">{help}</p>}
      {reason && <p id={`${id}-reason`} className="text-sm text-amber-800">{labels.whyRequired}: <bdi>{reason}</bdi></p>}
    </>
  );
  const errorText = error && <p id={`${id}-error`} className="text-sm text-red-700">{labels.answerErrors[error]}</p>;
  const invalid = error ? true : undefined;

  if (q.type === 'single_choice' || q.type === 'multiple_choice') {
    const multi = q.type === 'multiple_choice';
    const chosen = new Set(Array.isArray(value) ? value : value ? [value] : []);
    return (
      <fieldset aria-describedby={describedBy} aria-invalid={invalid} className="space-y-2">
        <legend className="font-medium">{title}</legend>
        {notes}
        {q.options.map((o) => (
          <label key={o.id} className="flex items-center gap-3 rounded-md border border-slate-200 px-3 py-2.5 has-checked:border-blue-600 has-checked:bg-blue-50">
            <input type={multi ? 'checkbox' : 'radio'} name={`${multi ? 'm' : 'q'}:${q.id}`} value={o.id}
              defaultChecked={chosen.has(o.id)} className="size-4" />
            <bdi>{pickText(o.label, locale)}</bdi>
          </label>
        ))}
        {errorText}
      </fieldset>
    );
  }

  const text = typeof value === 'string' ? value : '';
  const common = { id, name: `q:${q.id}`, defaultValue: text, 'aria-describedby': describedBy, 'aria-invalid': invalid };
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block font-medium">{title}</label>
      {notes}
      {q.type === 'long_text' ? <textarea {...common} rows={5} maxLength={5000} dir="auto" className={input} />
        : q.type === 'short_text' ? <input {...common} maxLength={500} dir="auto" className={input} />
        // Text with a numeric keyboard rather than type=number, so Persian digits can be typed.
        : q.type === 'number' ? <input {...common} inputMode="decimal" dir="ltr" className={`${input} max-w-[12rem]`} />
        : <input {...common} type="date" className={`${input} max-w-[14rem]`} />}
      {errorText}
    </div>
  );
}
