/** For the platform's health check: the web process is up. (The API has its own, with a database check.) */
export const dynamic = 'force-dynamic';

export function GET() {
  return Response.json({ status: 'ok' });
}
