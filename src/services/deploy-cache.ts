import { once } from 'node:events';
import {
  buildDeployWarmupStages, DEPLOY_WARMUP_COLLECTION_POSTS, DEPLOY_WARMUP_HOME_POSTS, type DeployCacheCatalog,
} from '@/lib/cache-impact';
import { getPrisma } from '@/lib/prisma';
import { PUBLIC_POST_WHERE } from '@/lib/post-visibility';
import { getAllCategories } from '@/services/category';
import { getAllTags } from '@/services/tag';
import { getCollectionShowcaseList } from '@/services/collection';
import { getPostList } from '@/services/post';
import { requestCacheOrigin } from '@/services/cache-refresh';

const ORIGIN_CONCURRENCY = 3;
const WARMUP_DEADLINE_MS = 180_000;

export async function getDeployCacheCatalog(): Promise<DeployCacheCatalog> {
  const prisma = await getPrisma();
  const [posts, tags, categories, collections] = await Promise.all([
    prisma.tbPost.findMany({ where: PUBLIC_POST_WHERE, select: { path: true } }),
    getAllTags(),
    getAllCategories(),
    prisma.tbCollection.findMany({ where: { status: 1, is_delete: 0 }, select: { slug: true } }),
  ]);
  return {
    postPaths: posts.map(({ path }) => path).filter(Boolean),
    tagNames: tags.map(([tag]) => tag),
    categoryNames: categories.map(([category]) => category),
    collectionSlugs: collections.map(({ slug }) => slug),
  };
}

export async function warmDeployCache() {
  const signal = AbortSignal.timeout(WARMUP_DEADLINE_MS);
  const origin = `http://127.0.0.1:${process.env.PORT || '3000'}`;
  const [home, collections] = await Promise.race([
    Promise.all([
      getPostList({ pageNum: 1, pageSize: DEPLOY_WARMUP_HOME_POSTS, hide: '0', seo_indexable: true }),
      getCollectionShowcaseList(DEPLOY_WARMUP_COLLECTION_POSTS),
    ]),
    once(signal, 'abort').then(() => { throw signal.reason; }),
  ]);
  const stages = buildDeployWarmupStages(home.record, collections);
  const planned = stages.reduce((count, paths) => count + paths.length, 0);
  const failed: string[] = [];
  let succeeded = 0;
  let skipped = 0;

  for (const paths of stages) {
    let next = 0;
    const worker = async () => {
      while (!signal.aborted && next < paths.length) {
        const path = paths[next++];
        try {
          const response = await requestCacheOrigin(path, fetch, signal, origin);
          await response.arrayBuffer();
          if (response.ok) succeeded++;
          else failed.push(path);
        } catch {
          failed.push(path);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(ORIGIN_CONCURRENCY, paths.length) }, worker));
    skipped += paths.length - next;
  }

  const result = { planned, succeeded, failed, skipped, timedOut: signal.aborted };
  console.info('[部署源站预热]', result);
  return result;
}
