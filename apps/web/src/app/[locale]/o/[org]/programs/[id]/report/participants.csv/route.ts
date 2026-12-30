import { NextResponse, type NextRequest } from 'next/server';
import { apiRaw } from '@/lib/api';

/** Passes the API's CSV export through to the browser as a download. */
export async function GET(request: NextRequest, { params }: RouteContext<'/[locale]/o/[org]/programs/[id]/report/participants.csv'>) {
  const { locale, org, id } = await params;
  const res = await apiRaw(`/o/${encodeURIComponent(org)}/programs/${encodeURIComponent(id)}/participants.csv`);
  if (res.status === 401) return NextResponse.redirect(new URL(`/${locale}/sign-in`, request.url));
  if (res.status === 429) return new NextResponse('Busy, please try again in a minute', { status: 429 });
  if (res.status !== 200) return new NextResponse('Not found', { status: 404 });
  return new NextResponse(res.body, {
    headers: {
      'content-type': res.headers.get('content-type') ?? 'text/csv; charset=utf-8',
      'content-disposition': res.headers.get('content-disposition') ?? 'attachment; filename="participants.csv"',
      'cache-control': 'no-store',
    },
  });
}
