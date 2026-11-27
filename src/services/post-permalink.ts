import { getPrisma } from '@/lib/prisma';
import { decodePostPath, legacyPostPath } from '@/lib/post-path';
import { isPublicPost, PUBLIC_POST_WHERE } from '@/lib/post-visibility';

const select = { id: true, path: true, slug: true, hide: true, is_delete: true, seo_indexable: true } as const;

export async function findPublicLegacyPost(path: string) {
  const prisma = await getPrisma();
  const registered = await prisma.tbPost.findMany({
    where: { legacy_paths: { array_contains: path } },
    select,
    take: 2,
  });
  if (registered.length > 0) {
    return registered.length === 1 && isPublicPost(registered[0]) ? registered[0] : null;
  }

  const segments = decodePostPath(path);
  if (!legacyPostPath(segments) || segments[3].includes('/')) return null;
  const rawPath = '/' + segments.join('/');
  const fallback = (await prisma.tbPost.findMany({
    where: { ...PUBLIC_POST_WHERE, path: rawPath },
    select,
  })).filter(({ path }) => path === rawPath);
  return fallback.length === 1 ? fallback[0] : null;
}
