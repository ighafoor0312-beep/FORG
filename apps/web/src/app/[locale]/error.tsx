'use client';

import { useErrorMessages } from '@/components/error-messages';

/**
 * Shown when a page fails: most often the service is busy (many people at once near a
 * deadline). Nothing the person typed in a form is lost by trying again.
 */
export default function ErrorPage({ reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const m = useErrorMessages();
  return (
    <section role="alert" className="space-y-4 text-center">
      <h1 className="text-2xl font-bold">{m.title}</h1>
      <p className="text-slate-700">{m.body}</p>
      <button type="button" onClick={() => reset()} className="rounded-md bg-blue-700 px-4 py-2 font-semibold text-white hover:bg-blue-800">
        {m.retry}
      </button>
    </section>
  );
}
