import { NextResponse } from 'next/server';
import { z } from 'zod';
import { collectPostCacheImpact } from '@/lib/cache-impact';
import { isAuthorizedInternalCacheRequest } from '@/lib/internal-cache-auth';
import { getLegacyPostPaths } from '@/lib/post-path';
import { getPrisma } from '@/lib/prisma';
import { bestEffortCacheRead } from '@/services/cache-impact-snapshot';
import { getCollectionsByPostId } from '@/services/collection';
import { serializePost } from '@/services/post';
import { scheduleCacheImpact } from '@/services/cache-refresh';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

const requestSchema = z.object({
  postId: z.number().int().positive(),
  previousPath: z.string().min(1).max(255),
});

export async function POST(request: Request) {
  if (!isAuthorizedInternalCacheRequest(request)) {
    return NextResponse.json({ status: false, message: '未授权' }, { status: 401 });
  }

  const parsed = requestSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) {
    return NextResponse.json({ status: false, message: '请求参数无效' }, { status: 400 });
  }

  const prisma = await getPrisma();
  const post = await prisma.tbPost.findUnique({ where: { id: parsed.data.postId } });
  if (!post?.slug || !getLegacyPostPaths(post.legacy_paths).includes(parsed.data.previousPath)) {
    return NextResponse.json({ status: false, message: '文章或旧链接不存在' }, { status: 404 });
  }

  const collections = await bestEffortCacheRead(
    `post:${post.id}:permalink-collections`,
    () => getCollectionsByPostId(post.id),
    [],
  );
  const after = serializePost(post);
  const before = { ...after, path: parsed.data.previousPath };
  scheduleCacheImpact(collectPostCacheImpact({
    kind: 'update',
    before,
    after,
    beforeCollections: collections,
    afterCollections: collections,
    changedFields: ['path'],
  }));
  return NextResponse.json({ status: true });
}
