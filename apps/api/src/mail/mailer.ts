import { Logger } from '@nestjs/common';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  /** Provider tag for delivery statistics, e.g. "sign-in-code". */
  tag?: string;
}

export interface Mailer {
  send(message: MailMessage): Promise<void>;
}

/**
 * The provider will never accept this message (bad address, recipient suppressed
 * after a hard bounce or spam complaint). The worker records it and does not retry.
 */
export class PermanentMailError extends Error {
  override name = 'PermanentMailError';
}

/** Development only: prints messages to the log, including sign-in codes. */
export class ConsoleMailer implements Mailer {
  private readonly logger = new Logger('Mail');
  async send(m: MailMessage) {
    this.logger.log(`To: ${m.to} | ${m.subject}\n${m.text}`);
  }
}
