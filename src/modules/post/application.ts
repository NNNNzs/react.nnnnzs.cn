import { resolveCollections } from './infrastructure/collections';
import type { TbPost } from '@/generated/prisma-client/client';
import type { AuthUser } from '@/types/auth';
import { POST_EDIT, POST_CREATE, POST_DELETE, POST_RESTORE } from '@/constants/permissions';
import { hasPermissionCode, hasDataPermission, canViewPost } from '@/lib/permission';
import { getPrisma } from '@/lib/prisma';
import { collectPostCacheImpact } from '@/lib/cache-impact';
import { scheduleCacheImpact } from '@/services/cache-refresh';
import { bestEffortCacheRead } from '@/services/cache-impact-snapshot';
import { addPostsToCollection, removePostsFromCollection, getCollectionsByPostId } from '@/services/collection';
import { wakeIndexJob } from '@/services/embedding/embedding-queue';
import { lockPost } from '@/services/embedding/index-outbox';
import { createPost, getPostByIdIncludingDeleted, setPostDeletion, serializePost, writePostUpdate } from '@/services/post';

export class EditArticleError extends Error {
  constructor(message: string, readonly status: 403 | 404 | 409) { super(message); }
}

/** HTTP PUT / PATCH 和 MCP 共用的文章编辑事务。 */
async function saveArticle(
  user: AuthUser,
  id: number,
  data: Partial<TbPost>,
  collections: { add?: string; remove?: string },
  rollback?: number,
) {
  const prisma = await getPrisma();
  const result = await prisma.$transaction(async tx => {
    await lockPost(tx, id);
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
    if (rollback !== undefined) {
      const version = await tx.tbPostVersion.findFirst({ where: { post_id: id, version: rollback } });
      if (!version) throw new EditArticleError('文章版本不存在', 404);
      data = { content: version.content };
    }
    const updated = await writePostUpdate(tx, before, data, user.id, rollback !== undefined);
    return { before, ...updated, beforeCollections, afterCollections: await snapshot('after') };
  });

  if (result.action) wakeIndexJob(id, result.after.title);
  const after = serializePost(result.after);
  if (result.before.is_delete === 0) {
    const changedFields = Object.keys(data);
    if (collections.add || collections.remove) changedFields.push('collections');
    scheduleCacheImpact(collectPostCacheImpact({
      kind: rollback === undefined ? 'update' : 'rollback', before: serializePost(result.before), after, changedFields,
      beforeCollections: result.beforeCollections, afterCollections: result.afterCollections,
    }));
  }
  const visible = canViewPost(user, after);
  return { post: visible ? after : { id }, version: visible ? result.version : null };
}

export async function editArticle(user: AuthUser, id: number, data: Partial<TbPost>, collections: { add?: string; remove?: string } = {}) {
  return (await saveArticle(user, id, data, collections)).post;
}

export async function rollbackArticle(user: AuthUser, id: number, version: number) {
  return (await saveArticle(user, id, {}, {}, version)).version;
}

export async function createArticle(user: AuthUser, data: Parameters<typeof createPost>[0], collections = '') {
  if (!hasPermissionCode(user, POST_CREATE)) throw new EditArticleError('无权限创建文章', 403);
  const post = await createPost({ ...data, created_by: user.id }, async (id, tx) => {
    for (const group of await resolveCollections(tx, collections)) {
      await addPostsToCollection(group, [id], user.id, tx);
    }
  });
  scheduleCacheImpact(collectPostCacheImpact({
    kind: 'create', after: post, afterCollections: collections
      ? await bestEffortCacheRead(`post:${post.id}:collections`, () => getCollectionsByPostId(post.id), [])
      : [],
  }));
  return post;
}

export async function deleteArticle(user: AuthUser, id: number) {
  const post = await getPostByIdIncludingDeleted(id);
  if (!post || post.is_delete) throw new EditArticleError('文章不存在', 404);
  if (!hasPermissionCode(user, POST_DELETE) || !hasDataPermission(user, POST_DELETE, post.created_by)) {
    throw new EditArticleError('无权限删除此文章', 403);
  }
  const beforeCollections = await bestEffortCacheRead(
    `post:${id}:before-delete-collections`, () => getCollectionsByPostId(id), [],
  );
  if (!await setPostDeletion(id, true)) throw new EditArticleError('文章不存在', 404);
  scheduleCacheImpact(collectPostCacheImpact({ kind: 'delete', before: post, after: null, beforeCollections }));
  return { success: true, post: canViewPost(user, post) ? post : null };
}

export async function restoreArticle(user: AuthUser, id: number) {
  const before = await getPostByIdIncludingDeleted(id);
  if (!before) throw new EditArticleError('文章不存在', 404);
  if (!hasPermissionCode(user, POST_RESTORE) || !hasDataPermission(user, POST_RESTORE, before.created_by)) {
    throw new EditArticleError('无权限恢复此文章', 403);
  }
  if (!before.is_delete) throw new EditArticleError('文章未处于删除状态', 409);
  const collections = await bestEffortCacheRead(
    `post:${id}:restore-collections`, () => getCollectionsByPostId(id), [],
  );
  const after = await setPostDeletion(id, false);
  if (!after) throw new EditArticleError('文章恢复失败', 409);
  scheduleCacheImpact(collectPostCacheImpact({
    kind: 'update', before, after, beforeCollections: collections,
    afterCollections: collections, changedFields: ['is_delete'],
  }));
  return canViewPost(user, after) ? after : { id };
}
