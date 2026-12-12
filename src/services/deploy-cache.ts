import { once } from 'node:events';
import {
  buildDeployWarmupStages, type DeployCacheCatalog,
} from '@/lib/cache-impact';
import { getPrisma } from '@/lib/prisma';
import { getLegacyPostPaths, getPostPublicPath, isPostPermalink, POST_PATH_PREFIX } from '@/lib/post-path';
import { isPublicPost, PUBLIC_POST_WHERE } from '@/lib/post-visibility';
import { getAllCategories } from '@/services/category';
import { getAllTags } from '@/services/tag';
import { getCollectionShowcaseList } from '@/services/collection';
import { getPreloadPosts, loadPreloadConfig } from '@/services/post-preload';
import { runWarmupStages } from '@/services/warmup';

const WARMUP_DEADLINE_MS = 180_000;

export async function getDeployCacheCatalog(): Promise<DeployCacheCatalog> {
  const prisma = await getPrisma();
  const [posts, tags, categories, collections] = await Promise.all([
    prisma.tbPost.findMany({
      select: { path: true, slug: true, legacy_paths: true, hide: true, is_delete: true, seo_indexable: true },
    }),
    getAllTags(),
    getAllCategories(),
    prisma.tbCollection.findMany({ where: { status: 1, is_delete: 0 }, select: { slug: true } }),
  ]);
  return {
    postPaths: posts.filter(isPublicPost).map(getPostPublicPath).filter(Boolean),
    legacyPostPaths: posts.flatMap(({ legacy_paths }) => getLegacyPostPaths(legacy_paths)),
    tagNames: tags.map(([tag]) => tag),
    categoryNames: categories.map(([category]) => category),
    collectionSlugs: collections.map(({ slug }) => slug),
  };
}

export async function warmDeployCache() {
  const signal = AbortSignal.timeout(WARMUP_DEADLINE_MS);
  const startedAt = Date.now();
  const deadline = once(signal, 'abort').then(() => { throw signal.reason; });
  const { warmup } = await Promise.race([loadPreloadConfig(), deadline]);
  const [posts, collections] = await Promise.race([
    Promise.all([
      getPreloadPosts('warmup', warmup),
      warmup.collectionLimit ? getCollectionShowcaseList(warmup.collectionPosts, warmup.collectionLimit) : [],
    ]),
    deadline,
  ]);
  const stages = buildDeployWarmupStages(posts, collections, warmup.collectionPosts);
  const prisma = await getPrisma();
  const redirects = await Promise.race([
    prisma.tbPost.findMany({
      where: {
        ...PUBLIC_POST_WHERE,
        slug: { in: stages[2].filter(isPostPermalink).map((path) => path.slice(POST_PATH_PREFIX.length)) },
      },
      select: { path: true, slug: true, legacy_paths: true },
    }),
    deadline,
  ]);
  const destinations = new Map(redirects.flatMap((post) =>
    getLegacyPostPaths(post.legacy_paths).map((path) => [path, getPostPublicPath(post)] as const),
  ));
  stages.push([...destinations.keys()]);
  return runWarmupStages({ stages, destinations, signal, startedAt, concurrency: warmup.concurrency, timeoutMs: warmup.timeoutMs });
}
