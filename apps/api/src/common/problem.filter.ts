import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { STATUS_CODES } from 'node:http';
import type { Response } from 'express';
import { describeError } from './log-safe.js';

/** All errors leave as RFC 9457 Problem Details. Unexpected errors never leak internals. */
@Catch()
export class ProblemFilter implements ExceptionFilter {
  private readonly logger = new Logger('Error');

  catch(exception: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<Response>();
    let status = 500;
    let body: Record<string, unknown> = { title: 'Internal Server Error' };
    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const r = exception.getResponse();
      const extra = typeof r === 'object' && r !== null ? (r as Record<string, unknown>) : { detail: r };
      const { message, statusCode: _s, error, ...rest } = extra;
      body = { title: STATUS_CODES[status] ?? (error as string), detail: rest.detail ?? message, ...rest };
    } else {
      this.logger.error(describeError(exception, true));
    }
    res.status(status).type('application/problem+json').json({ type: 'about:blank', status, ...body });
  }
}
