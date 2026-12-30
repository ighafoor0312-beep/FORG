import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import type { FormView, ProgramView, QuestionType } from '@foroz/contracts';
import { isLocale, routing } from '@/i18n/routing';
import { api } from '@/lib/api';
import { FormBuilder, FormPreview, type BuilderLabels } from './form-builder';

const TYPES: QuestionType[] = ['short_text', 'long_text', 'single_choice', 'multiple_choice', 'number', 'date'];

export default async function FormPage({ params }: PageProps<'/[locale]/o/[org]/programs/[id]/form'>) {
  const { locale, org, id } = await params;
  if (!isLocale(locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations('FormBuilder');
  const applicant = Object.fromEntries(
    await Promise.all(routing.locales.map(async (l) => {
      const tl = await getTranslations({ locale: l, namespace: 'FormBuilder' });
      return [l, { optional: tl('optional'), whyRequired: tl('whyRequired') }] as const;
    })),
  ) as BuilderLabels['applicant'];

  const base = `/o/${encodeURIComponent(org)}/programs/${encodeURIComponent(id)}`;
  const [program, form] = await Promise.all([api<ProgramView>(base), api<FormView>(`${base}/form`)]);
  if (program.status === 401 || form.status === 401) redirect(`/${locale}/sign-in`);
  if (program.status !== 200 || !program.data || form.status !== 200 || !form.data) notFound();

  const labels: BuilderLabels = {
    languages: { en: t('languages.en'), 'fa-AF': t('languages.fa-AF'), ps: t('languages.ps') },
    types: Object.fromEntries(TYPES.map((k) => [k, t(`types.${k}`)])) as Record<QuestionType, string>,
    question: t('question'),
    questionText: t('questionText'),
    help: t('help'),
    helpSummary: t('helpSummary'),
    type: t('type'),
    required: t('required'),
    demographic: t('demographic'),
    demographicHint: t('demographicHint'),
    requiredReason: t('requiredReason'),
    requiredReasonHint: t('requiredReasonHint'),
    options: t('options'),
    option: t('option'),
    addOption: t('addOption'),
    removeOption: t('removeOption'),
    moveUp: t('moveUp'),
    moveDown: t('moveDown'),
    remove: t('remove'),
    addQuestion: t('addQuestion'),
    empty: t('empty'),
    save: t('save'),
    saving: t('saving'),
    savedVersion: t('savedVersion', { version: '{version}' }),
    unsaved: t('unsaved'),
    preview: t('preview'),
    previewEmpty: t('previewEmpty'),
    applicant,
    errors: {
      label: t('errors.label'),
      options: t('errors.options'),
      requiredReason: t('errors.requiredReason'),
      invalid: t('errors.invalid'),
      conflict: t('errors.conflict'),
      forbidden: t('errors.forbidden'),
      unavailable: t('errors.unavailable'),
    },
  };

  return (
    // The editor shows three languages side by side plus a preview: wider than the site's
    // reading column, so this page breaks out of it on large screens.
    <section className="relative left-1/2 w-[min(72rem,100vw-2rem)] -translate-x-1/2 space-y-6">
      <Link href={`/${locale}${base}`} className="text-sm text-blue-700 underline"><bdi>{program.data.name}</bdi></Link>
      <div>
        <h1 className="text-2xl font-bold">{t('title')}</h1>
        <p className="mt-1 max-w-3xl text-slate-600">{t('intro')}</p>
      </div>
      {form.data.canEdit ? (
        <FormBuilder org={org} programId={id} initial={form.data.questions} initialVersion={form.data.version} labels={labels} />
      ) : (
        <>
          <p className="text-sm text-slate-600">{t('readOnly')}</p>
          <FormPreview questions={form.data.questions as never} labels={labels} />
        </>
      )}
    </section>
  );
}
