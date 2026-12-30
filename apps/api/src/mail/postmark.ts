import { PermanentMailError, type MailMessage, type Mailer } from './mailer.js';

/**
 * Postmark's single-email API (POST /email, X-Postmark-Server-Token).
 * The token "POSTMARK_API_TEST" makes Postmark accept messages without delivering them.
 */
export class PostmarkMailer implements Mailer {
  constructor(
    private readonly opts: {
      serverToken: string;
      from: string;
      messageStream?: string;
      baseUrl?: string;
      timeoutMs?: number;
    },
  ) {}

  async send(m: MailMessage): Promise<void> {
    const res = await fetch(`${this.opts.baseUrl ?? 'https://api.postmarkapp.com'}/email`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        'X-Postmark-Server-Token': this.opts.serverToken,
      },
      body: JSON.stringify({
        From: this.opts.from,
        To: m.to,
        Subject: m.subject,
        TextBody: m.text,
        Tag: m.tag,
        MessageStream: this.opts.messageStream ?? 'outbound',
        // Sign-in codes must not be rewritten or tracked.
        TrackOpens: false,
        TrackLinks: 'None',
      }),
      signal: AbortSignal.timeout(this.opts.timeoutMs ?? 10_000),
    });
    if (res.ok) return;

    const body = (await res.json().catch(() => ({}))) as { ErrorCode?: number; Message?: string };
    const detail = `Postmark ${res.status}, ErrorCode ${body.ErrorCode ?? '?'}: ${body.Message ?? res.statusText}`;
    // 300: invalid recipient or message; 406: recipient inactive (hard bounce, spam complaint, suppressed).
    // These depend on the message, so retrying cannot help. Everything else (bad token,
    // account not approved, rate limit, outage) may be fixed later, so it is retried.
    if (res.status === 422 && (body.ErrorCode === 300 || body.ErrorCode === 406)) {
      throw new PermanentMailError(detail);
    }
    throw new Error(detail);
  }
}
