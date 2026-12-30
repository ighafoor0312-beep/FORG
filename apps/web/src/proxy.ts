import createMiddleware from 'next-intl/middleware';
import { type NextRequest, NextResponse } from 'next/server';
import { isLocale, routing } from './i18n/routing';
import { SESSION_COOKIE } from './lib/session-cookie';

const intl = createMiddleware(routing);

/** Paths under /{locale}/ that need no session: sign-in, public program pages and certificate checks. */
const PUBLIC_SECTIONS = new Set(['sign-in', 'p', 'verify']);

const IDLE_SECONDS = Number(process.env.SESSION_IDLE_HOURS ?? 12) * 3600;

/**
 * Locale routing, plus an optimistic redirect to sign-in when there is no session
 * cookie. This is only a convenience: the API checks every request itself.
 *
 * Sessions slide on the server (each use extends them), so every page request also
 * renews the cookie for another idle period. Without this the browser would drop the
 * cookie a fixed time after sign-in, however active the person was. A cookie that
 * outlives its server session is harmless: the API refuses it and sign-in follows.
 */
export default function proxy(request: NextRequest) {
  const [, first, second] = request.nextUrl.pathname.split('/');
  const session = request.cookies.get(SESSION_COOKIE)?.value;
  const hasSession = Boolean(session);
  if (first && isLocale(first) && !PUBLIC_SECTIONS.has(second ?? '') && !hasSession) {
    // Come back here after signing in (e.g. from a link in an email). The sign-in page
    // only honours paths under /o/ and /p/, so this cannot send anyone off-site.
    const rest = request.nextUrl.pathname.slice(first.length + 1);
    const target = new URL(`/${first}/sign-in`, request.url);
    if (rest.startsWith('/o/')) target.searchParams.set('next', rest);
    return NextResponse.redirect(target);
  }
  const response = intl(request);
  // Page loads only: form posts (server actions) include sign-out, which deletes the cookie.
  if (session && request.method === 'GET') {
    response.cookies.set(SESSION_COOKIE, session, {
      httpOnly: true, secure: process.env.COOKIE_SECURE !== 'false', sameSite: 'lax', path: '/', maxAge: IDLE_SECONDS,
    });
  }
  return response;
}

export const config = {
  // Everything except API routes, Next internals and files with an extension.
  matcher: ['/((?!api|_next|_vercel|.*\\..*).*)'],
};
