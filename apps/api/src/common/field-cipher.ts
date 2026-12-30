import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

const PREFIX = 'enc:v1:';
const JSON_KEY = '$enc';

/**
 * Application-level encryption for sensitive fields (phone numbers, free-text
 * application answers), on top of the database's own encryption at rest: a stolen
 * database dump or backup does not reveal them without the key, which lives outside
 * the database (a secrets manager in production).
 *
 * AES-256-GCM with a random IV per value. The organization id is bound in as
 * associated data, so a value copied into another tenant's row does not decrypt.
 * Values written before encryption was switched on (no prefix) are read as they are;
 * `pnpm encrypt-fields` encrypts them in place.
 */
export class FieldCipher {
  private readonly key: Buffer;

  constructor(base64Key: string) {
    this.key = Buffer.from(base64Key, 'base64');
    if (this.key.length !== 32) throw new Error('FIELD_ENCRYPTION_KEY must be 32 bytes, base64-encoded');
  }

  static isSealedText = (v: string) => v.startsWith(PREFIX);
  static isSealedJson = (v: unknown) => typeof v === 'object' && v !== null && JSON_KEY in v;

  /** Empty strings stay empty (erased or never given), so "is there a phone?" needs no key. */
  sealText(orgId: string, plain: string): string {
    if (plain === '' || FieldCipher.isSealedText(plain)) return plain;
    const iv = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', this.key, iv);
    cipher.setAAD(Buffer.from(`foroz:${orgId}`));
    const body = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
    return PREFIX + Buffer.concat([iv, cipher.getAuthTag(), body]).toString('base64url');
  }

  openText(orgId: string, stored: string): string {
    if (!FieldCipher.isSealedText(stored)) return stored;
    const raw = Buffer.from(stored.slice(PREFIX.length), 'base64url');
    const decipher = createDecipheriv('aes-256-gcm', this.key, raw.subarray(0, 12));
    decipher.setAAD(Buffer.from(`foroz:${orgId}`));
    decipher.setAuthTag(raw.subarray(12, 28));
    return Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString('utf8');
  }

  /** A JSON value is stored as {"$enc": "<sealed text>"}; an empty object stays empty. */
  sealJson(orgId: string, value: unknown): unknown {
    if (FieldCipher.isSealedJson(value)) return value;
    if (typeof value === 'object' && value !== null && Object.keys(value).length === 0) return value;
    return { [JSON_KEY]: this.sealText(orgId, JSON.stringify(value)) };
  }

  openJson<T>(orgId: string, stored: unknown): T {
    if (!FieldCipher.isSealedJson(stored)) return stored as T;
    return JSON.parse(this.openText(orgId, (stored as Record<string, string>)[JSON_KEY]!)) as T;
  }
}
