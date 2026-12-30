import { describe, expect, it } from 'vitest';
import { loadConfig } from '../src/config.js';
import { describeError } from '../src/common/log-safe.js';
import { FieldCipher } from '../src/common/field-cipher.js';
import { connectionConfig } from '@foroz/db';

const base = { DATABASE_URL: 'postgres://u:p@localhost:5432/db', FIELD_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64') };

describe('production settings', () => {
  it('refuses insecure cookies and http origins in production', () => {
    expect(() => loadConfig({ ...base, NODE_ENV: 'production', COOKIE_SECURE: 'false', ALLOWED_ORIGINS: 'https://app.example' }))
      .toThrow(/Secure in production/);
    expect(() => loadConfig({ ...base, NODE_ENV: 'production', ALLOWED_ORIGINS: 'https://app.example,http://app.example' }))
      .toThrow(/https origins/);
    expect(loadConfig({ ...base, NODE_ENV: 'production', ALLOWED_ORIGINS: 'https://app.example' }).COOKIE_SECURE).toBe(true);
    // Development keeps working with the local defaults.
    expect(loadConfig({ ...base, COOKIE_SECURE: 'false' }).COOKIE_SECURE).toBe(false);
  });
});

describe('error logging', () => {
  it('keeps query parameters (personal data) out of the log', () => {
    const cause = Object.assign(new Error('duplicate key value violates unique constraint "users_email_key"'), {
      code: '23505', detail: 'Key (email)=(someone@example.org) already exists.',
    });
    const err = new Error('Failed query: insert into users (email) values ($1)\nparams: someone@example.org', { cause });
    const text = describeError(err, true);
    expect(text).toContain('Database error 23505: duplicate key value violates unique constraint "users_email_key"');
    expect(text).not.toContain('someone@example.org');
    expect(text).not.toContain('insert into');
    expect(text).toMatch(/\n\s+at /);
    expect(describeError(new TypeError('boom'))).toBe('TypeError: boom');
  });
});

describe('field encryption', () => {
  const cipher = new FieldCipher(Buffer.alloc(32, 9).toString('base64'));
  const org = '11111111-1111-4111-8111-111111111111';

  it('round-trips text and JSON, leaves empty values empty and reads old plain values', () => {
    const sealed = cipher.sealText(org, '+93 70 000 0000');
    expect(sealed).toMatch(/^enc:v1:/);
    expect(sealed).not.toBe(cipher.sealText(org, '+93 70 000 0000')); // fresh IV each time
    expect(cipher.openText(org, sealed)).toBe('+93 70 000 0000');
    expect(cipher.sealText(org, '')).toBe('');
    expect(cipher.openText(org, 'plain old value')).toBe('plain old value');
    expect(cipher.sealText(org, sealed)).toBe(sealed); // never double-encrypted

    const answers = { why: 'برای آموختن', age: '19' };
    const box = cipher.sealJson(org, answers);
    expect(JSON.stringify(box)).not.toContain('19');
    expect(cipher.openJson(org, box)).toEqual(answers);
    expect(cipher.sealJson(org, {})).toEqual({});
    expect(cipher.openJson(org, { legacy: true })).toEqual({ legacy: true });
  });

  it('refuses a value moved to another organization, a tampered value or the wrong key', () => {
    const sealed = cipher.sealText(org, 'secret');
    expect(() => cipher.openText('22222222-2222-4222-8222-222222222222', sealed)).toThrow();
    const raw = Buffer.from(sealed.slice('enc:v1:'.length), 'base64url');
    raw[raw.length - 1]! ^= 1; // flip one bit of the ciphertext
    const flipped = `enc:v1:${raw.toString('base64url')}`;
    expect(() => cipher.openText(org, flipped)).toThrow();
    expect(() => new FieldCipher(Buffer.alloc(32, 8).toString('base64')).openText(org, sealed)).toThrow();
    expect(() => new FieldCipher('dG9vIHNob3J0')).toThrow(/32 bytes/);
  });
});

describe('database TLS', () => {
  it('verifies a managed database against its own CA when one is given', () => {
    const url = 'postgres://u:p@db-foroz.example.ondigitalocean.com:25060/foroz?sslmode=require';
    expect(connectionConfig(url, '')).toEqual({ connectionString: url });
    const cfg = connectionConfig(url, '-----BEGIN CERTIFICATE-----\\nABC\\n-----END CERTIFICATE-----');
    expect(cfg.connectionString).toBe('postgres://u:p@db-foroz.example.ondigitalocean.com:25060/foroz');
    expect(cfg.ssl).toEqual({ ca: '-----BEGIN CERTIFICATE-----\nABC\n-----END CERTIFICATE-----', rejectUnauthorized: true });
  });
});
