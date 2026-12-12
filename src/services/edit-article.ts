import type { Prisma, TbPost } from '@/generated/prisma-client/client';
import type { AuthUser } from '@/types/auth';
import { POST_EDIT } from '@/constants/permissions';
import { hasPermissionCode, hasDataPermission, canViewPost } from '@/lib/permission';
import { getPrisma } from '@/lib/prisma';
import { collectPostCacheImpact } from '@/lib/cache-impact';
import { scheduleCacheImpact } from './cache-refresh';
import { bestEffortCacheRead } from './cache-impact-snapshot';
import { addPostsToCollection, removePostsFromCollection, getCollectionsByPostId } from './collection';
import { schedulePostEmbedding, serializePost, writePostUpdate } from './post';

export class EditArticleError extends Error {
  constructor(message: string, readonly status: 403 | 404) { super(message); }
}

async function resolveCollections(tx: Prisma.TransactionClient, raw = '') {
  const ids = new Set<number>();
  for (const token of raw.split(',').map(value => value.trim()).filter(Boolean)) {
    const id = Number(token);
    if (Number.isSafeInteger(id) && id > 0) ids.add(id);
    else {
      const collection = await tx.tbCollection.findFirst({
        where: { slug: token, status: 1, is_delete: 0 }, select: { id: true },
      });
      if (collection) ids.add(collection.id);
    }
  }
  return ids;
}

/** HTTP PUT / PATCH 和 MCP 共用的文章编辑事务。 */
export async function editArticle(
  user: AuthUser,
  id: number,
  data: Partial<TbPost>,
  collections: { add?: string; remove?: string } = {},
) {
  const prisma = await getPrisma();
  const result = await prisma.$transaction(async tx => {
    const before = await tx.tbPost.findUnique({ where: { id } });
    if (!before) throw new EditArticleError('文章不存在', 404);
    if (!hasPermissionCode(user, POST_EDIT) || !hasDataPermission(user, POST_EDIT, before.created_by)) {
      throw new EditArticleError('无权限编辑此文章', 403);
    }
    const snapshot = (stage: string) => before.is_delete === 0
      ? bestEffortCacheRead(`post:${id}:${stage}-collections`, () => getCollectionsByPostId(id, tx), [])
      : [];
    const beforeCollections = await snapshot('before');
    for (const group of await resolveCollections(tx, collections.add)) {
      await addPostsToCollection(group, [id], user.id, tx);
    }
    for (const group of await resolveCollections(tx, collections.remove)) {
      await removePostsFromCollection(group, [id], user.id, tx);
    }
    const after = await writePostUpdate(tx, before, data, user.id);
    return { before, after, beforeCollections, afterCollections: await snapshot('after') };
  });

  schedulePostEmbedding(result.before, result.after);
  const after = serializePost(result.after);
  if (result.before.is_delete === 0) {
    const changedFields = Object.keys(data);
    if (collections.add || collections.remove) changedFields.push('collections');
    scheduleCacheImpact(collectPostCacheImpact({
      kind: 'update', before: serializePost(result.before), after, changedFields,
      beforeCollections: result.beforeCollections, afterCollections: result.afterCollections,
    }));
  }
  return canViewPost(user, after) ? after : { id };
}
