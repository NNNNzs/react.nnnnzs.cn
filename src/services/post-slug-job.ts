import { Prisma } from '@/generated/prisma-client/client';
import { getAIConfig } from '@/lib/ai-config';
import { createPostSlugGenerator } from '@/lib/ai-post-slug';
import { POST_SLUG_SCENARIO } from '@/lib/ai-scenarios';
import { getLegacyPostPaths, postPath } from '@/lib/post-path';
import { getRssBaseUrl, getRssPostUrl } from '@/lib/rss-post-url';
import { getPrisma } from '@/lib/prisma';
import { TaskQueue, type QueueTask } from '@/services/queue/task-queue';

interface PostSlugTaskPayload {
  postId: number;
}

type PostSlugTask = QueueTask<'post-slug', PostSlugTaskPayload>;

async function updatePendingPostSlug(postId: number) {
  const prisma = await getPrisma();
  const post = await prisma.tbPost.findUnique({
    where: { id: postId },
  });

  if (!post) return;
  if (post.slug) {
    if (post.slug_pending) {
      await prisma.tbPost.updateMany({ where: { id: postId, slug_pending: true }, data: { slug_pending: false } });
    }
    await refreshPostPermalinkCache(postId, post.path);
    return;
  }
  if (!post.slug_pending) return;
  if (!post.title?.trim()) throw new Error(`文章 ${postId} 没有标题，无法生成固定链接`);

  const config = await getAIConfig(POST_SLUG_SCENARIO);
  const generateSlug = createPostSlugGenerator(config);
  const forbidden = new Set<string>();

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const slug = await generateSlug(post.title, { unavailableSlugs: [...forbidden] });
    const aliasPath = postPath(slug);
    try {
      const result = await prisma.$transaction(async (tx) => {
        const current = await tx.tbPost.findUnique({
          where: { id: postId },
          select: { id: true, path: true, title: true, slug: true, slug_pending: true, legacy_paths: true, rss_guid: true },
        });
        if (!current || !current.slug_pending || current.slug) return { kind: 'skipped' as const };
        if (current.title !== post.title) return { kind: 'stale' as const };

        const owner = await tx.tbPost.findFirst({
          where: {
            id: { not: postId },
            OR: [
              { slug },
              { path: aliasPath },
              { legacy_paths: { array_contains: aliasPath } },
            ],
          },
          select: { id: true },
        });
        if (owner) return { kind: 'collision' as const };

        const aliases = new Set(getLegacyPostPaths(current.legacy_paths));
        aliases.add(current.path);
        const updated = await tx.tbPost.update({
          where: { id: postId },
          data: {
            slug,
            slug_pending: false,
            legacy_paths: [...aliases].sort(),
            rss_guid: current.rss_guid ?? getRssPostUrl(getRssBaseUrl(), current.path),
          },
        });
        return { kind: 'updated' as const, post: updated };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.Serializable });

      if (result.kind === 'collision') {
        forbidden.add(slug);
        continue;
      }
      if (result.kind === 'skipped') return;
      if (result.kind === 'stale') throw new Error(`文章 ${postId} 的标题已变化，将按新标题重试`);

      await refreshPostPermalinkCache(postId, post.path);
      return;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && ['P2002', 'P2034'].includes(error.code)) {
        forbidden.add(slug);
        continue;
      }
      throw error;
    }
  }

  throw new Error(`文章 ${postId} 的固定链接多次与现有链接重复`);
}

async function refreshPostPermalinkCache(postId: number, previousPath: string) {
  const secret = process.env.CDN_PURGE_SECRET;
  if (!secret) {
    console.warn(`[文章固定链接] ${postId} 已更新，CDN_PURGE_SECRET 未配置，缓存将在过期后更新`);
    return;
  }

  const port = process.env.PORT || '3000';
  const response = await fetch(`http://127.0.0.1:${port}/api/internal/cache/revalidate-post`, {
    method: 'POST',
    headers: { authorization: `Bearer ${secret}`, 'content-type': 'application/json' },
    body: JSON.stringify({ postId, previousPath }),
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`文章 ${postId} 缓存刷新接口返回 HTTP ${response.status}`);
}

export const postSlugQueue = new TaskQueue<PostSlugTask>(
  { name: 'post-slug', concurrency: 2, maxRetries: 2, retryDelay: 5_000, checkInterval: 1_000 },
  {
    process: async (task) => updatePendingPostSlug(task.payload.postId),
    onRetry: (task, _error, nextAttempt) => {
      void _error;
      console.warn(`[文章固定链接] ${task.payload.postId} 生成失败，准备第 ${nextAttempt} 次重试`);
    },
    onFailure: (task, _error) => {
      void _error;
      console.error(`[文章固定链接] ${task.payload.postId} 后台处理未完成，安排延迟重试`);
      const retryTimer = setTimeout(() => {
        queuePostSlugGeneration({ postId: task.payload.postId, title: task.title || '' });
      }, 5 * 60_000);
      retryTimer.unref();
    },
  },
);

export function queuePostSlugGeneration({ postId, title }: { postId: number; title: string }) {
  postSlugQueue.add({
    id: String(postId),
    type: 'post-slug',
    payload: { postId },
    title,
    priority: 5,
    addTime: Date.now(),
  });
}

export async function recoverPendingPostSlugTasks() {
  const prisma = await getPrisma();
  const posts = await prisma.tbPost.findMany({
    where: { slug_pending: true },
    select: { id: true, title: true },
    orderBy: { id: 'asc' },
  });
  postSlugQueue.addBatch(posts.map((post) => ({
    id: String(post.id),
    type: 'post-slug' as const,
    payload: { postId: post.id },
    title: post.title || '',
    priority: 5,
    addTime: Date.now(),
  })));
  return posts.length;
}
