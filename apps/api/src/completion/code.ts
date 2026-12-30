import { randomInt } from 'node:crypto';

/** No 0/O, 1/I/L or U: easy to read aloud and to type from a printed page. */
const ALPHABET = '23456789ABCDEFGHJKMNPQRSTVWXYZ';

/** A verification code like 7KQM-4WXR-PN2D: 12 random characters, about 59 bits. */
export function certificateCode(): string {
  const chars = Array.from({ length: 12 }, () => ALPHABET[randomInt(ALPHABET.length)]);
  return [0, 4, 8].map((i) => chars.slice(i, i + 4).join('')).join('-');
}

/** Accepts codes typed with spaces, lower case or without dashes. */
export function normalizeCode(input: string): string | null {
  const raw = input.toUpperCase().replace(/[^0-9A-Z]/g, '');
  if (raw.length !== 12 || [...raw].some((c) => !ALPHABET.includes(c))) return null;
  return `${raw.slice(0, 4)}-${raw.slice(4, 8)}-${raw.slice(8)}`;
}
