'use client';

import { useState, useTransition } from 'react';
import { CHOICE_TYPES, SaveFormInput, pickText, type FormQuestion, type LocalizedText, type QuestionType } from '@foroz/contracts';
import { saveForm, type SaveFormResult } from './actions';

const LOCALES = [
  { code: 'en', dir: 'ltr' },
  { code: 'fa-AF', dir: 'rtl' },
  { code: 'ps', dir: 'rtl' },
] as const;
type Loc = (typeof LOCALES)[number]['code'];
const TYPES: QuestionType[] = ['short_text', 'long_text', 'single_choice', 'multiple_choice', 'number', 'date'];

export interface BuilderLabels {
  languages: Record<Loc, string>;
  types: Record<QuestionType, string>;
  question: string;
  questionText: string;
  help: string;
  helpSummary: string;
  type: string;
  required: string;
  demographic: string;
  demographicHint: string;
  requiredReason: string;
  requiredReasonHint: string;
  options: string;
  option: string;
  addOption: string;
  removeOption: string;
  moveUp: string;
  moveDown: string;
  remove: string;
  addQuestion: string;
  empty: string;
  save: string;
  saving: string;
  savedVersion: string;
  unsaved: string;
  preview: string;
  previewEmpty: string;
  /** In each language, since the preview shows the applicant's view. */
  applicant: Record<Loc, { optional: string; whyRequired: string }>;
  errors: {
    label: string;
    options: string;
    requiredReason: string;
    invalid: string;
    conflict: string;
    forbidden: string;
    unavailable: string;
  };
}

type Draft = Required<Pick<FormQuestion, 'id' | 'type' | 'label' | 'help' | 'required' | 'demographic' | 'requiredReason' | 'options'>>;

const newId = (prefix: string) => `${prefix}${Math.random().toString(36).slice(2, 9)}`;
const blankOption = () => ({ id: newId('o'), label: {} as LocalizedText });

const field =
  'block w-full rounded-md border border-slate-300 bg-white px-2.5 py-1.5 text-sm focus:border-blue-700 focus:outline-none';
const small = 'rounded-md border border-slate-300 px-2.5 py-1 text-sm hover:bg-slate-100 disabled:opacity-40';

/** One input per language, each in its own writing direction. */
function TextPerLanguage({
  idBase, value, onChange, labels, multiline = false, invalid = false,
}: {
  idBase: string; value: LocalizedText; onChange: (v: LocalizedText) => void; labels: BuilderLabels; multiline?: boolean; invalid?: boolean;
}) {
  return (
    <div className="grid gap-2 md:grid-cols-3">
      {LOCALES.map(({ code, dir }) => {
        const id = `${idBase}-${code}`;
        const props = {
          id, lang: code, dir, value: value[code] ?? '', className: field, 'aria-invalid': invalid || undefined,
          onChange: (e: { target: { value: string } }) => onChange({ ...value, [code]: e.target.value }),
        };
        return (
          <div key={code}>
            <label htmlFor={id} className="mb-0.5 block text-xs text-slate-600">{labels.languages[code]}</label>
            {multiline ? <textarea rows={2} maxLength={1000} {...props} /> : <input maxLength={1000} {...props} />}
          </div>
        );
      })}
    </div>
  );
}

function Preview({ questions, labels }: { questions: Draft[]; labels: BuilderLabels }) {
  const [lang, setLang] = useState<Loc>('en');
  const dir = LOCALES.find((l) => l.code === lang)!.dir;
  const words = labels.applicant[lang];
  return (
    <section aria-labelledby="preview-title" className="rounded-lg border border-slate-200 bg-white p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 id="preview-title" className="text-lg font-semibold">{labels.preview}</h2>
        <div role="group" aria-label={labels.preview} className="flex gap-1">
          {LOCALES.map(({ code }) => (
            <button key={code} type="button" aria-pressed={lang === code} onClick={() => setLang(code)}
              className={`rounded-md px-2.5 py-1 text-sm ${lang === code ? 'bg-blue-700 text-white' : 'border border-slate-300'}`}>
              {labels.languages[code]}
            </button>
          ))}
        </div>
      </div>
      {questions.length === 0 ? (
        <p className="text-sm text-slate-600">{labels.previewEmpty}</p>
      ) : (
        <ol lang={lang} dir={dir} className="space-y-5">
          {questions.map((q) => {
            const reason = q.demographic && q.required ? pickText(q.requiredReason, lang) : '';
            return (
              <li key={q.id} className="space-y-1">
                <p className="font-medium">
                  <bdi>{pickText(q.label, lang) || '…'}</bdi>
                  {!q.required && <span className="ms-2 text-sm font-normal text-slate-500">({words.optional})</span>}
                </p>
                {pickText(q.help, lang) && <p dir="auto" className="text-sm text-slate-600">{pickText(q.help, lang)}</p>}
                {reason && <p className="text-sm text-amber-800">{words.whyRequired}: <bdi>{reason}</bdi></p>}
                {CHOICE_TYPES.includes(q.type) ? (
                  <ul className="space-y-1">
                    {q.options.map((o) => (
                      <li key={o.id} className="flex items-center gap-2 text-sm">
                        <input type={q.type === 'single_choice' ? 'radio' : 'checkbox'} disabled aria-hidden />
                        <bdi>{pickText(o.label, lang) || '…'}</bdi>
                      </li>
                    ))}
                  </ul>
                ) : q.type === 'long_text' ? (
                  <div className="h-16 rounded-md border border-slate-300 bg-slate-50" />
                ) : (
                  <div className="h-9 max-w-xs rounded-md border border-slate-300 bg-slate-50" />
                )}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

export function FormBuilder({
  org, programId, initial, initialVersion, labels,
}: { org: string; programId: string; initial: FormQuestion[]; initialVersion: number; labels: BuilderLabels }) {
  const [questions, setQuestions] = useState<Draft[]>(initial as Draft[]);
  const [version, setVersion] = useState(initialVersion);
  const [saved, setSaved] = useState(JSON.stringify(initial));
  const [result, setResult] = useState<SaveFormResult | null>(null);
  const [addType, setAddType] = useState<QuestionType>('short_text');
  const [pending, start] = useTransition();
  const dirty = JSON.stringify(questions) !== saved;

  /** Problems as "index.field", from local checks or the API; a field's problem clears when it is edited. */
  const [problems, setProblems] = useState<Set<string>>(new Set());
  const showResult = (r: SaveFormResult) => {
    setResult(r);
    setProblems(new Set(r.ok ? [] : (r.paths ?? []).map((p) => p.split('.').slice(1, 3).join('.'))));
  };
  const has = (i: number, f: string) => problems.has(`${i}.${f}`);

  const update = (i: number, patch: Partial<Draft>) => {
    setQuestions((qs) => qs.map((q, j) => (j === i ? { ...q, ...patch } : q)));
    const keys = Object.keys(patch).map((k) => `${i}.${k}`);
    if (keys.some((k) => problems.has(k))) setProblems((ps) => new Set([...ps].filter((p) => !keys.includes(p))));
  };
  // Positions change when questions move or go, so old highlights would point at the wrong one.
  const restructure = (fn: (qs: Draft[]) => Draft[]) => {
    setQuestions(fn);
    setProblems(new Set());
  };
  const move = (i: number, by: number) =>
    restructure((qs) => {
      const next = [...qs];
      const [q] = next.splice(i, 1);
      next.splice(i + by, 0, q!);
      return next;
    });
  const changeType = (i: number, type: QuestionType) => {
    const q = questions[i]!;
    const choice = CHOICE_TYPES.includes(type);
    update(i, { type, options: choice ? (q.options.length ? q.options : [blankOption(), blankOption()]) : [] });
  };
  const add = () =>
    setQuestions((qs) => [...qs, {
      id: newId('q'), type: addType, label: {}, help: {}, required: false, demographic: false, requiredReason: {},
      options: CHOICE_TYPES.includes(addType) ? [blankOption(), blankOption()] : [],
    }]);

  const save = () => {
    const payload = { baseVersion: version, questions };
    const local = SaveFormInput.safeParse(payload);
    if (!local.success) {
      showResult({ ok: false, error: 'invalid', paths: local.error.issues.map((x) => x.path.join('.')) });
      return;
    }
    start(async () => {
      const r = await saveForm(org, programId, payload);
      showResult(r);
      if (r.ok) {
        setVersion(r.version);
        setSaved(JSON.stringify(questions));
      }
    });
  };

  return (
    <div className="grid gap-6 xl:grid-cols-2">
      <div className="space-y-4">
        {questions.length === 0 && (
          <p className="rounded-lg border border-dashed border-slate-300 bg-white p-6 text-slate-600">{labels.empty}</p>
        )}
        {questions.map((q, i) => {
          const base = `q${i}`;
          return (
            <fieldset key={q.id} className="space-y-4 rounded-lg border border-slate-200 bg-white p-4">
              <legend className="sr-only">{labels.question} {i + 1}</legend>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold">{labels.question} {i + 1}</span>
                <div className="flex flex-wrap gap-1">
                  <button type="button" className={small} onClick={() => move(i, -1)} disabled={i === 0}>{labels.moveUp}</button>
                  <button type="button" className={small} onClick={() => move(i, 1)} disabled={i === questions.length - 1}>{labels.moveDown}</button>
                  <button type="button" className={`${small} text-red-700`} onClick={() => restructure((qs) => qs.filter((_, j) => j !== i))}>
                    {labels.remove}
                  </button>
                </div>
              </div>

              <div>
                <p className="mb-1 text-sm font-medium">{labels.questionText}</p>
                <TextPerLanguage idBase={`${base}-label`} value={q.label} onChange={(label) => update(i, { label })} labels={labels} invalid={has(i, 'label')} />
                {has(i, 'label') && <p className="mt-1 text-sm text-red-700">{labels.errors.label}</p>}
              </div>

              <details>
                <summary className="cursor-pointer text-sm text-blue-700">{labels.helpSummary}</summary>
                <div className="mt-2">
                  <p className="mb-1 text-sm font-medium">{labels.help}</p>
                  <TextPerLanguage idBase={`${base}-help`} value={q.help} onChange={(help) => update(i, { help })} labels={labels} multiline />
                </div>
              </details>

              <div className="flex flex-wrap items-end gap-6">
                <div>
                  <label htmlFor={`${base}-type`} className="mb-1 block text-sm font-medium">{labels.type}</label>
                  <select id={`${base}-type`} value={q.type} onChange={(e) => changeType(i, e.target.value as QuestionType)} className={field}>
                    {TYPES.map((t) => <option key={t} value={t}>{labels.types[t]}</option>)}
                  </select>
                </div>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={q.required} onChange={(e) => update(i, { required: e.target.checked })} />
                  {labels.required}
                </label>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={q.demographic} onChange={(e) => update(i, { demographic: e.target.checked })}
                    aria-describedby={`${base}-demo-hint`} />
                  {labels.demographic}
                </label>
              </div>
              <p id={`${base}-demo-hint`} className="-mt-2 text-xs text-slate-600">{labels.demographicHint}</p>

              {q.demographic && q.required && (
                <div className="rounded-md bg-amber-50 p-3">
                  <p className="text-sm font-medium">{labels.requiredReason}</p>
                  <p className="mb-2 text-xs text-slate-700">{labels.requiredReasonHint}</p>
                  <TextPerLanguage idBase={`${base}-reason`} value={q.requiredReason} onChange={(requiredReason) => update(i, { requiredReason })}
                    labels={labels} invalid={has(i, 'requiredReason')} />
                  {has(i, 'requiredReason') && <p className="mt-1 text-sm text-red-700">{labels.errors.requiredReason}</p>}
                </div>
              )}

              {CHOICE_TYPES.includes(q.type) && (
                <div className="space-y-3">
                  <p className="text-sm font-medium">{labels.options}</p>
                  {q.options.map((o, k) => (
                    <div key={o.id} className="flex items-start gap-2">
                      <div className="flex-1">
                        <span className="sr-only">{labels.option} {k + 1}</span>
                        <TextPerLanguage idBase={`${base}-opt${k}`} value={o.label} labels={labels} invalid={has(i, 'options')}
                          onChange={(label) => update(i, { options: q.options.map((x, m) => (m === k ? { ...x, label } : x)) })} />
                      </div>
                      <button type="button" className={`${small} mt-5`} aria-label={`${labels.removeOption} ${k + 1}`}
                        onClick={() => update(i, { options: q.options.filter((_, m) => m !== k) })}>×</button>
                    </div>
                  ))}
                  <button type="button" className={small} onClick={() => update(i, { options: [...q.options, blankOption()] })}>{labels.addOption}</button>
                  {has(i, 'options') && <p className="text-sm text-red-700">{labels.errors.options}</p>}
                </div>
              )}
            </fieldset>
          );
        })}

        <div className="flex flex-wrap items-end gap-2 rounded-lg border border-slate-200 bg-white p-4">
          <div>
            <label htmlFor="add-type" className="mb-1 block text-sm font-medium">{labels.type}</label>
            <select id="add-type" value={addType} onChange={(e) => setAddType(e.target.value as QuestionType)} className={field}>
              {TYPES.map((t) => <option key={t} value={t}>{labels.types[t]}</option>)}
            </select>
          </div>
          <button type="button" onClick={add} className="rounded-md border border-blue-700 px-3 py-1.5 text-sm font-medium text-blue-800 hover:bg-blue-50">
            {labels.addQuestion}
          </button>
        </div>

        <div className="sticky bottom-0 flex flex-wrap items-center gap-4 border-t border-slate-200 bg-slate-50 py-3">
          <button type="button" onClick={save} disabled={pending || !dirty}
            className="rounded-md bg-blue-700 px-4 py-2.5 font-semibold text-white hover:bg-blue-800 disabled:opacity-50">
            {pending ? labels.saving : labels.save}
          </button>
          <p role="status" className="text-sm">
            {result && !result.ok && (result.error !== 'invalid' || problems.size > 0) ? (
              <span className="text-red-700">{labels.errors[result.error]}</span>
            ) : dirty ? (
              <span className="text-amber-800">{labels.unsaved}</span>
            ) : version > 0 ? (
              <span className="text-green-800">{labels.savedVersion.replace('{version}', String(version))}</span>
            ) : null}
          </p>
        </div>
      </div>

      <div className="xl:sticky xl:top-4 xl:self-start">
        <Preview questions={questions} labels={labels} />
      </div>
    </div>
  );
}

export { Preview as FormPreview };
