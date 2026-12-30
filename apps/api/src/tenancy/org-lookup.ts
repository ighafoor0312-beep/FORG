import { eq } from 'drizzle-orm';
import { organizations, type Db } from '@foroz/db';
import { OrgSlug } from '@foroz/contracts';

/** An active organization by slug, or null. Organizations are global (no RLS). */
export async function findActiveOrg(db: Db, slug: unknown): Promise<{ id: string; slug: string; name: string } | null> {
  const parsed = OrgSlug.safeParse(slug);
  if (!parsed.success) return null;
  const [org] = await db
    .select({ id: organizations.id, slug: organizations.slug, name: organizations.name, status: organizations.status })
    .from(organizations)
    .where(eq(organizations.slug, parsed.data));
  if (!org || org.status !== 'active') return null;
  return { id: org.id, slug: org.slug, name: org.name };
}
