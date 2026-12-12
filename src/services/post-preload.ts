import { isPostSlug, postPath } from '@/lib/post-path';
import { INDEXABLE_POST_WHERE } from '@/lib/post-visibility';
import { preloadSettings, resolvePreloadConfig } from '@/lib/post-preload-config';

export async function loadPreloadConfig() {
  const { configByKeys } = await import('@/services/config');
  return resolvePreloadConfig(await configByKeys(preloadSettings.map(item => item.key)));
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
  options: { recentCount: number; hotCount: number },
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
