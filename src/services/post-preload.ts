import { isPostSlug, postPath } from '@/lib/post-path';
import { INDEXABLE_POST_WHERE } from '@/lib/post-visibility';

export function boundedInteger(value: string | undefined, fallback: number, min: number, max: number) {
  if (!value || !/^\d+$/.test(value.trim())) return fallback;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed >= min ? Math.min(parsed, max) : fallback;
}

export function getPreloadOptions(mode: 'build' | 'warmup', env: Record<string, string | undefined> = process.env) {
  if (mode === 'build') {
    return {
      recentCount: boundedInteger(env.BUILD_PREGENERATE_RECENT_POSTS, 5, 0, 100),
      hotCount: boundedInteger(env.BUILD_PREGENERATE_HOT_POSTS, 5, 0, 100),
    };
  }
  return {
    recentCount: boundedInteger(env.WARMUP_RECENT_POSTS, 30, 0, 500),
    hotCount: boundedInteger(env.WARMUP_HOT_POSTS, 30, 0, 500),
  };
}

async function queryPosts(order: 'date' | 'visitors', take: number) {
  const { prisma } = await import('@/lib/prisma');
  return prisma.tbPost.findMany({
    where: { ...INDEXABLE_POST_WHERE, slug: { not: null } },
    select: { id: true, slug: true },
    orderBy: [{ [order]: 'desc' }, { id: 'desc' }],
    take,
  });
}

/** 构建和部署共用候选集，先在数据库筛选并限制行数，不加载正文或统计总数。 */
export async function getPreloadPosts(
  mode: 'build' | 'warmup',
  options = getPreloadOptions(mode),
  query = queryPosts,
) {
  const { recentCount, hotCount } = options;
  const [recent, hot] = await Promise.all([
    recentCount ? query('date', recentCount) : [],
    hotCount ? query('visitors', hotCount) : [],
  ]);
  const ids = new Set<number>();
  const posts = new Map<string, { id: number; slug: string; path: string }>();
  for (const { id, slug } of [...recent, ...hot]) {
    if (!slug || !isPostSlug(slug) || ids.has(id) || posts.has(slug)) continue;
    ids.add(id);
    posts.set(slug, { id, slug, path: postPath(slug) });
  }
  console.info(`[${mode}] recent=${recent.length} hot=${hot.length} unique=${posts.size}`);
  return [...posts.values()];
}
