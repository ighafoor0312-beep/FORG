import Link from 'next/link';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { isLocale } from '@/i18n/routing';
import { ProgramForm } from '../program-form';
import { formLabels, formValues, timeZoneOptions } from '../shared';

export default async function NewProgramPage({ params }: PageProps<'/[locale]/o/[org]/programs/new'>) {
  const { locale, org } = await params;
  if (!isLocale(locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations('Programs');
  const { zones, names } = timeZoneOptions(locale);

  return (
    <section className="max-w-2xl space-y-6">
      <Link href={`/${locale}/o/${org}/programs`} className="text-sm text-blue-700 underline">{t('backToList')}</Link>
      <h1 className="text-2xl font-bold">{t('form.createTitle')}</h1>
      <div className="rounded-lg border border-slate-200 bg-white p-6">
        <ProgramForm locale={locale} org={org} values={formValues()} timeZones={zones} timeZoneNames={names}
          labels={await formLabels('create')} />
      </div>
    </section>
  );
}
