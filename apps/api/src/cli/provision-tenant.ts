/**
 * Platform-operator command: creates a tenant, its first owner, and an audit entry.
 * Runs with DATABASE_ADMIN_URL, the only path that may create organizations.
 *
 *   pnpm provision-tenant -- --slug foroz --name "FOROZ" --owner-email you@example.org --reason "Pilot tenant"
 */
import { parseArgs } from 'node:util';
import { pathToFileURL } from 'node:url';
import { auditLogs, createDb, memberships, organizations, roleAssignments, users, type Db } from '@foroz/db';
import { ProvisionTenantInput } from '@foroz/contracts';
import { eq } from 'drizzle-orm';

export async function provisionTenant(adminDb: Db, raw: unknown) {
  const input = ProvisionTenantInput.parse(raw);
  return adminDb.transaction(async (tx) => {
    const [org] = await tx.insert(organizations).values({ slug: input.slug, name: input.name }).returning();
    if (!org) throw new Error('organization insert failed');
    await tx.insert(users).values({ email: input.ownerEmail }).onConflictDoNothing({ target: users.email });
    const [owner] = await tx.select().from(users).where(eq(users.email, input.ownerEmail));
    if (!owner) throw new Error('owner upsert failed');
    await tx.insert(memberships).values({ organizationId: org.id, userId: owner.id });
    await tx.insert(roleAssignments).values({ organizationId: org.id, userId: owner.id, role: 'org_owner' });
    await tx.insert(auditLogs).values({
      organizationId: org.id,
      actorUserId: null,
      action: 'tenant.provisioned',
      targetType: 'organization',
      targetId: org.id,
      after: { slug: input.slug, name: input.name, ownerEmail: input.ownerEmail },
      reason: `platform operator: ${input.reason}`,
    });
    return { organizationId: org.id, ownerUserId: owner.id };
  });
}

// Compare as URLs: paths with spaces are percent-encoded in import.meta.url.
const isMain = process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const { values } = parseArgs({
    options: {
      slug: { type: 'string' },
      name: { type: 'string' },
      'owner-email': { type: 'string' },
      reason: { type: 'string' },
    },
  });
  const url = process.env.DATABASE_ADMIN_URL;
  if (!url) {
    console.error('DATABASE_ADMIN_URL is required');
    process.exit(1);
  }
  const handle = createDb(url, { max: 1 });
  try {
    const result = await provisionTenant(handle.db, {
      slug: values.slug,
      name: values.name,
      ownerEmail: values['owner-email'],
      reason: values.reason,
    });
    console.log(`Tenant created: ${values.slug} (${result.organizationId}). Owner can now sign in with ${values['owner-email']}.`);
  } finally {
    await handle.close();
  }
}
