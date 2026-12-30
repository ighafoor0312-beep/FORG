/**
 * Platform-operator command: encrypts phone numbers and application answers that
 * were stored before field encryption was switched on. Safe to run more than once:
 * values already encrypted are left alone. Runs with DATABASE_ADMIN_URL.
 *
 *   pnpm encrypt-fields
 */
import { pathToFileURL } from 'node:url';
import { applications, createDb, type Db } from '@foroz/db';
import { eq, sql } from 'drizzle-orm';
import { FieldCipher } from '../common/field-cipher.js';

export async function encryptFields(adminDb: Db, cipher: FieldCipher): Promise<number> {
  const rows = await adminDb
    .select({ id: applications.id, org: applications.organizationId, phone: applications.phone, answers: applications.answers })
    .from(applications)
    .where(sql`(${applications.phone} <> '' and ${applications.phone} not like 'enc:%')
            or (${applications.answers} <> '{}'::jsonb and not (${applications.answers} ? '$enc'))`);
  for (const r of rows) {
    await adminDb.update(applications)
      .set({ phone: cipher.sealText(r.org, r.phone), answers: cipher.sealJson(r.org, r.answers) })
      .where(eq(applications.id, r.id));
  }
  return rows.length;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const url = process.env.DATABASE_ADMIN_URL;
  const key = process.env.FIELD_ENCRYPTION_KEY;
  if (!url || !key) throw new Error('Set DATABASE_ADMIN_URL and FIELD_ENCRYPTION_KEY');
  const handle = createDb(url, { max: 1 });
  const n = await encryptFields(handle.db, new FieldCipher(key));
  console.log(`Encrypted ${n} application(s).`);
  await handle.close();
}
