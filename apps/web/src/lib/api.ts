import 'server-only';
import { cookies, headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { SECOND_FACTOR_CODES } from '@foroz/contracts';
import { SESSION_COOKIE } from './session-cookie';

const API_URL = process.env.API_INTERNAL_URL ?? 'http://localhost:3001/api/v1';

export interface ApiResult<T> {
  status: number;
  data: T | null;
  setCookies: string[];
}

/**
 * Server-side call to the API. Forwards only the session cookie and the client's
 * address (for rate limiting); the browser never talks to the API directly.
 */
/**
 * The client's address for the API's rate limits. Only the last entry of
 * X-Forwarded-For is used: that is the one our own reverse proxy added; anything
 * before it came from the client and could be made up. In production the web app
 * must sit behind a proxy that sets this header (see docs/operations/deployment.md).
 */
function clientAddress(h: Headers): string | null {
  // Platforms whose edge puts the visitor's address in a header of their own
  // (DigitalOcean App Platform: do-connecting-ip) name it here; the edge overwrites it.
  const trusted = process.env.CLIENT_IP_HEADER;
  if (trusted) return h.get(trusted)?.trim() || null;
  const last = h.get('x-forwarded-for')?.split(',').at(-1)?.trim();
  return last || h.get('x-real-ip');
}

/** The API turned the request away for too many requests; pages show the "busy" error page. */
export class BusyError extends Error {
  constructor() { super('The service is busy (429)'); }
}

/**
 * busyOk: the caller shows its own message for 429 (sign-in, certificate checks).
 * Otherwise a 429 throws BusyError, so a page never mistakes it for "not found".
 */
export async function api<T>(path: string, init: { method?: string; body?: unknown; busyOk?: boolean } = {}): Promise<ApiResult<T>> {
  const cookieStore = await cookies();
  const h = await headers();
  const session = cookieStore.get(SESSION_COOKIE)?.value;
  const forwardedFor = clientAddress(h);

  const res = await fetch(`${API_URL}${path}`, {
    method: init.method ?? 'GET',
    headers: {
      accept: 'application/json',
      ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
      ...(session ? { cookie: `${SESSION_COOKIE}=${session}` } : {}),
      ...(forwardedFor ? { 'x-forwarded-for': forwardedFor } : {}),
    },
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    cache: 'no-store',
  });
  if (res.status === 429 && !init.busyOk) throw new BusyError();
  const text = await res.text();
  if (res.status === 403 && text.includes('second_factor')) await secondFactorRedirect(text, h);
  return {
    status: res.status,
    data: text ? (JSON.parse(text) as T) : null,
    setCookies: res.headers.getSetCookie(),
  };
}

/**
 * The API wants this session to pass two-factor sign-in first (admin roles): go to
 * the two-factor page, and come back to the page the person was on afterwards.
 */
async function secondFactorRedirect(body: string, h: Headers) {
  const code = (JSON.parse(body) as { code?: string }).code;
  if (!SECOND_FACTOR_CODES.includes(code as (typeof SECOND_FACTOR_CODES)[number])) return;
  const path = (h.get('x-path') ?? '/').split('?')[0]!;
  const [, locale = 'en', ...rest] = path.split('/');
  const back = `/${rest.join('/')}`;
  redirect(`/${locale}/two-factor${back.length > 1 ? `?next=${encodeURIComponent(back)}` : ''}`);
}

export const cookieSecure = () => process.env.COOKIE_SECURE !== 'false';
export const sessionMaxAge = () => Number(process.env.SESSION_IDLE_HOURS ?? 12) * 3600;

/** Like api(), but hands back the API's response as is (for downloads such as CSV). */
export async function apiRaw(path: string): Promise<Response> {
  const session = (await cookies()).get(SESSION_COOKIE)?.value;
  const forwardedFor = clientAddress(await headers());
  return fetch(`${API_URL}${path}`, {
    headers: {
      ...(session ? { cookie: `${SESSION_COOKIE}=${session}` } : {}),
      ...(forwardedFor ? { 'x-forwarded-for': forwardedFor } : {}),
    },
    cache: 'no-store',
  });
}
