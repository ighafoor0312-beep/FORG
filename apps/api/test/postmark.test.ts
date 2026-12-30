import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PermanentMailError } from '../src/mail/mailer.js';
import { PostmarkMailer } from '../src/mail/postmark.js';

/** A stand-in for api.postmarkapp.com that records requests and replies as scripted. */
describe('Postmark mailer', () => {
  let server: http.Server;
  let baseUrl: string;
  const seen: { headers: http.IncomingHttpHeaders; body: Record<string, unknown>; url?: string }[] = [];
  let reply: { status: number; body: unknown } = { status: 200, body: {} };

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      let data = '';
      req.on('data', (c) => (data += c));
      req.on('end', () => {
        seen.push({ headers: req.headers, body: JSON.parse(data), url: req.url });
        res.writeHead(reply.status, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify(reply.body));
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  const mailer = () => new PostmarkMailer({ serverToken: 'POSTMARK_API_TEST', from: 'FOROZ <no-reply@foroz.me>', baseUrl });
  const message = { to: 'a@example.test', subject: 'Hi', text: 'Code 123456', tag: 'sign-in-code' };

  it('sends the documented request', async () => {
    reply = { status: 200, body: { ErrorCode: 0, Message: 'OK', MessageID: 'x' } };
    await mailer().send(message);
    const last = seen.at(-1)!;
    expect(last.url).toBe('/email');
    expect(last.headers['x-postmark-server-token']).toBe('POSTMARK_API_TEST');
    expect(last.body).toMatchObject({
      From: 'FOROZ <no-reply@foroz.me>', To: 'a@example.test', Subject: 'Hi', TextBody: 'Code 123456',
      Tag: 'sign-in-code', MessageStream: 'outbound', TrackOpens: false, TrackLinks: 'None',
    });
  });

  it.each([300, 406])('treats ErrorCode %i as permanent', async (code) => {
    reply = { status: 422, body: { ErrorCode: code, Message: 'nope' } };
    await expect(mailer().send(message)).rejects.toBeInstanceOf(PermanentMailError);
  });

  it.each([
    [401, 10],
    [422, 412],
    [429, undefined],
    [500, 101],
    [503, 100],
  ])('treats HTTP %i (ErrorCode %s) as temporary', async (status, code) => {
    reply = { status, body: code === undefined ? {} : { ErrorCode: code, Message: 'later' } };
    const err = await mailer().send(message).catch((e: Error) => e);
    expect(err).toBeInstanceOf(Error);
    expect(err).not.toBeInstanceOf(PermanentMailError);
  });
});
