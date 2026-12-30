'use client';

import { useActionState } from 'react';
import { saveProgram, type ProgramError, type ProgramField, type ProgramFormState } from './actions';

export interface ProgramFormValues {
  name: string;
  description: string;
  capacity: string;
  timezone: string;
  opensAt: string;
  closesAt: string;
  startsOn: string;
  endsOn: string;
}

export interface ProgramFormLabels {
  name: string;
  description: string;
  descriptionHint: string;
  capacity: string;
  capacityHint: string;
  timezone: string;
  timezoneHint: string;
  opensAt: string;
  closesAt: string;
  startsOn: string;
  endsOn: string;
  submit: string;
  saving: string;
  saved: string;
  errors: Record<ProgramError, string>;
}

const input =
  'block w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-base shadow-sm focus:border-blue-700 focus:outline-none aria-[invalid=true]:border-red-600';

function Field({
  id, label, hint, error, children,
}: { id: string; label: string; hint?: string; error?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1">
      <label htmlFor={id} className="block text-sm font-medium">{label}</label>
      {children}
      {hint && !error && <p id={`${id}-hint`} className="text-sm text-slate-600">{hint}</p>}
      {error && <p id={`${id}-error`} className="text-sm text-red-700">{error}</p>}
    </div>
  );
}

export function ProgramForm({
  locale, org, id, values, timeZones, timeZoneNames, labels,
}: {
  locale: string;
  org: string;
  id?: string;
  values: ProgramFormValues;
  timeZones: string[];
  timeZoneNames: Record<string, string>;
  labels: ProgramFormLabels;
}) {
  const [state, action, pending] = useActionState<ProgramFormState, FormData>(saveProgram, {});
  const err = (f: ProgramField) => (state.fieldErrors?.[f] ? labels.errors[state.fieldErrors[f]!] : undefined);
  const a11y = (fieldId: string, f: ProgramField, hasHint = false) => ({
    'aria-invalid': err(f) ? true : undefined,
    'aria-describedby': err(f) ? `${fieldId}-error` : hasHint ? `${fieldId}-hint` : undefined,
  });

  return (
    <form action={action} className="space-y-5" noValidate>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="org" value={org} />
      {id && <input type="hidden" name="id" value={id} />}

      <Field id="name" label={labels.name} error={err('name')}>
        <input id="name" name="name" required maxLength={200} defaultValue={values.name} dir="auto" className={input} {...a11y('name', 'name')} />
      </Field>

      <Field id="description" label={labels.description} hint={labels.descriptionHint}>
        <textarea id="description" name="description" rows={4} maxLength={5000} defaultValue={values.description} dir="auto"
          aria-describedby="description-hint" className={input} />
      </Field>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field id="capacity" label={labels.capacity} hint={labels.capacityHint} error={err('capacity')}>
          <input id="capacity" name="capacity" type="number" min={1} step={1} inputMode="numeric" dir="ltr"
            defaultValue={values.capacity} className={input} {...a11y('capacity', 'capacity', true)} />
        </Field>
        <Field id="timezone" label={labels.timezone} hint={labels.timezoneHint} error={err('timezone')}>
          <select id="timezone" name="timezone" defaultValue={values.timezone} className={input} {...a11y('timezone', 'timezone', true)}>
            {timeZones.map((tz) => (
              <option key={tz} value={tz}>{timeZoneNames[tz] ?? tz}</option>
            ))}
          </select>
        </Field>
      </div>

      <fieldset className="grid gap-5 sm:grid-cols-2">
        <Field id="opensAt" label={labels.opensAt} error={err('window')}>
          <input id="opensAt" name="opensAt" type="datetime-local" dir="ltr" defaultValue={values.opensAt}
            className={input} {...a11y('opensAt', 'window')} />
        </Field>
        <Field id="closesAt" label={labels.closesAt}>
          <input id="closesAt" name="closesAt" type="datetime-local" dir="ltr" defaultValue={values.closesAt}
            className={input} aria-invalid={err('window') ? true : undefined} />
        </Field>
      </fieldset>

      <fieldset className="grid gap-5 sm:grid-cols-2">
        <Field id="startsOn" label={labels.startsOn} error={err('dates')}>
          <input id="startsOn" name="startsOn" type="date" dir="ltr" defaultValue={values.startsOn}
            className={input} {...a11y('startsOn', 'dates')} />
        </Field>
        <Field id="endsOn" label={labels.endsOn}>
          <input id="endsOn" name="endsOn" type="date" dir="ltr" defaultValue={values.endsOn}
            className={input} aria-invalid={err('dates') ? true : undefined} />
        </Field>
      </fieldset>

      {state.error && <p role="alert" className="text-sm text-red-700">{labels.errors[state.error]}</p>}
      <div className="flex items-center gap-4">
        <button type="submit" disabled={pending}
          className="rounded-md bg-blue-700 px-4 py-2.5 font-semibold text-white hover:bg-blue-800 disabled:opacity-60">
          {pending ? labels.saving : labels.submit}
        </button>
        <p role="status" className="text-sm text-green-800">{state.saved && !pending ? labels.saved : ''}</p>
      </div>
    </form>
  );
}
