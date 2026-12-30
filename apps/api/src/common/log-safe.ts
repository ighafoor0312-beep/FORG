/**
 * An error described for the log without personal data. Drizzle's "Failed query"
 * errors carry the SQL and its parameters (emails, names, answers), so for those only
 * the database's own message and code are kept. Postgres puts row values in `detail`,
 * which is left out; its `message` names constraints and columns, never values.
 */
export function describeError(err: unknown, withStack = false): string {
  if (!(err instanceof Error)) return String(err);
  const cause = err.cause as { message?: string; code?: string } | undefined;
  const failedQuery = err.message.startsWith('Failed query');
  const head = failedQuery
    ? `Database error${cause?.code ? ` ${cause.code}` : ''}: ${cause?.message ?? 'query failed'} (query and parameters omitted)`
    : `${err.name}: ${err.message}`;
  if (!withStack || !err.stack) return head;
  // Drop the message lines from the stack; keep only the frames.
  const frames = err.stack.split('\n').filter((l) => /^\s+at /.test(l)).join('\n');
  return `${head}\n${frames}`;
}
