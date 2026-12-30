import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { pickText, type CourseListView, type CourseView, type ProgramView } from '@foroz/contracts';
import { isLocale } from '@/i18n/routing';
import { api } from '@/lib/api';
import { formatDate } from '@/lib/time';
import { archiveCourse, createCourse, updateCourse } from './actions';
import { COURSE_ERRORS, COURSE_NOTICES, type CourseError, type CourseNotice } from './codes';

const LOCALES = [['en', 'English'], ['fa-AF', 'دری'], ['ps', 'پښتو']] as const;
const inputClass = 'mt-1 w-full rounded-md border border-slate-300 px-3 py-2';

/** A program's courses: participants see them on their page, staff track progress on them. */
export default async function CoursesPage({ params, searchParams }: PageProps<'/[locale]/o/[org]/programs/[id]/courses'>) {
  const { locale, org, id } = await params;
  if (!isLocale(locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations('Courses');
  const query = await searchParams;
  const error = COURSE_ERRORS.find((k) => k === query.error) as CourseError | undefined;
  const notice = COURSE_NOTICES.find((k) => k === query.ok) as CourseNotice | undefined;
  const at = typeof query.at === 'string' ? query.at : undefined;

  const base = `/o/${encodeURIComponent(org)}/programs/${encodeURIComponent(id)}`;
  const [res, program] = await Promise.all([api<CourseListView>(`${base}/courses`), api<ProgramView>(base)]);
  if (res.status === 401) redirect(`/${locale}/sign-in`);
  if (res.status !== 200 || !res.data || !program.data) notFound();
  const { items, canManage } = res.data;
  const hidden = (
    <>
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="org" value={org} />
      <input type="hidden" name="programId" value={id} />
    </>
  );
  const flash = (where?: string) => (where === at || (!where && !at)) && (
    <>
      {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-3 text-sm text-red-800">{t(`errors.${error}`)}</p>}
      {notice && <p role="status" className="rounded-md border border-green-200 bg-green-50 p-3 text-sm text-green-800">{t(`notices.${notice}`)}</p>}
    </>
  );

  const fieldset = (c?: CourseView) => (
    <div className="space-y-3">
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">{t('titleField')}</legend>
        {LOCALES.map(([l, name]) => (
          <label key={l} className="block text-sm">{name}
            <input name={`title.${l}`} maxLength={200} defaultValue={c?.title[l]} dir={l === 'en' ? 'ltr' : 'rtl'} lang={l} className={inputClass} />
          </label>
        ))}
        <p className="text-xs text-slate-600">{t('titleHint')}</p>
      </fieldset>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium">{t('descriptionField')}</legend>
        {LOCALES.map(([l, name]) => (
          <label key={l} className="block text-sm">{name}
            <textarea name={`description.${l}`} rows={2} maxLength={1000} defaultValue={c?.description[l]} dir={l === 'en' ? 'ltr' : 'rtl'} lang={l} className={inputClass} />
          </label>
        ))}
      </fieldset>
      <label className="block text-sm font-medium">{t('url')}
        <input name="url" type="url" maxLength={500} defaultValue={c?.url} dir="ltr" placeholder="https://" className={inputClass} />
        <span className="mt-1 block text-xs font-normal text-slate-600">{t('urlHint')}</span>
      </label>
      <div className="flex flex-wrap items-end gap-6">
        <label className="block text-sm font-medium">{t('dueOn')}
          <input name="dueOn" type="date" defaultValue={c?.dueOn ?? ''} className={inputClass} />
        </label>
        <label className="flex items-center gap-2 pb-2 text-sm">
          <input type="checkbox" name="required" defaultChecked={c ? c.required : true} className="h-4 w-4" />{t('requiredField')}
        </label>
      </div>
    </div>
  );

  return (
    <section className="space-y-6">
      <Link href={`/${locale}/o/${org}/programs/${id}`} className="text-sm text-blue-700 underline"><bdi>{program.data.name}</bdi></Link>
      <div>
        <h1 className="text-2xl font-bold">{t('title')}</h1>
        <p className="mt-1 text-slate-600">{t('intro')}</p>
      </div>
      {flash()}
      {items.length === 0 ? <p className="text-slate-600">{t('none')}</p> : (
        <ul className="space-y-3">
          {items.map((c) => (
            <li key={c.id} id={`c-${c.id}`} className={`space-y-2 rounded-lg border p-4 ${c.archived ? 'border-slate-200 bg-slate-50' : 'border-slate-200 bg-white'}`}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className={`font-semibold ${c.archived ? 'text-slate-500' : ''}`}><bdi>{pickText(c.title, locale)}</bdi></h2>
                <span className="text-sm text-slate-600">
                  {c.archived ? t('archived') : c.required ? t('required') : t('optional')}
                  {c.dueOn && <> · {t('due', { date: formatDate(c.dueOn, locale) })}</>}
                </span>
              </div>
              {c.url && <a href={c.url} target="_blank" rel="noopener noreferrer" dir="ltr" className="block truncate text-sm text-blue-700 underline">{c.url}</a>}
              {flash(c.id)}
              {canManage && (
                <div className="flex flex-wrap items-start gap-3">
                  {!c.archived && (
                    <details className="w-full rounded-md border border-slate-200 p-3">
                      <summary className="cursor-pointer text-sm font-medium text-blue-800">{t('edit')}</summary>
                      <form action={updateCourse} className="mt-3 space-y-3">
                        {hidden}<input type="hidden" name="courseId" value={c.id} />
                        {fieldset(c)}
                        <button className="rounded-md bg-blue-700 px-4 py-2 font-semibold text-white hover:bg-blue-800">{t('save')}</button>
                      </form>
                    </details>
                  )}
                  <form action={archiveCourse}>
                    {hidden}<input type="hidden" name="courseId" value={c.id} />
                    <input type="hidden" name="archived" value={String(!c.archived)} />
                    <button className="rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm hover:bg-slate-100">{c.archived ? t('restore') : t('archive')}</button>
                  </form>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {canManage && (
        <form id="add" action={createCourse} className="space-y-3 rounded-lg border border-slate-200 bg-white p-5">
          <h2 className="text-lg font-semibold">{t('add')}</h2>
          {flash('add')}
          {hidden}
          {fieldset()}
          <button className="rounded-md bg-blue-700 px-4 py-2 font-semibold text-white hover:bg-blue-800">{t('create')}</button>
          <p className="text-xs text-slate-600">{t('archiveHint')}</p>
        </form>
      )}
    </section>
  );
}
