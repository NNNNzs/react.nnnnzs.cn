import assert from 'node:assert/strict';
import test from 'node:test';
import type { SerializedPost } from '@/dto/post.dto';
import {
  buildDeployWarmupStages,
  collectCollectionCacheImpact,
  collectDeployCacheImpact,
  collectPostCacheImpact,
  normalizeCacheImpactPlan,
  publicRoute,
  type CacheImpactPlan,
} from '@/lib/cache-impact';
import { createCacheRefreshQueue } from '@/services/cache-refresh';
import { getPostCacheVersion } from '@/lib/post-cache-version';
import { classifyTencentCdnTargets } from '@/services/tencent-cdn';

function post(overrides: Partial<SerializedPost> = {}): SerializedPost {
  return {
    id: 1,
    title: 'old-title',
    content: 'old content',
    description: 'description',
    path: '/2026/07/31/old-title',
    date: '2026-07-31T00:00:00.000Z',
    updated: '2026-07-31T08:00:00.000Z',
    tags: ['old/tag', 'shared'],
    category: 'old category',
    cover: null,
    layout: 'post',
    hide: '0',
    is_delete: 0,
    seo_indexable: true,
    likes: 0,
    visitors: 0,
    created_by: 1,
    ...overrides,
  } as SerializedPost;
}

test('dynamic public routes encode names and normalize slashes', () => {
  assert.equal(publicRoute.post('https://www.nnnnzs.cn/a/b/'), '/a/b');
  assert.equal(publicRoute.tag('前端/Next.js'), '/tags/%E5%89%8D%E7%AB%AF%2FNext.js');
  assert.equal(publicRoute.category('Web 开发'), '/categories/Web%20%E5%BC%80%E5%8F%91');
  assert.equal(publicRoute.collection('reading list'), '/collections/reading%20list');
});

test('content update refreshes detail, RSS and current collections only', () => {
  const before = post();
  const after = post({
    content: 'new content',
    updated: '2026-07-31T08:01:00.000Z',
  });
  const plan = collectPostCacheImpact({
    kind: 'update',
    before,
    after,
    beforeCollections: [{ slug: 'series-a' }],
    afterCollections: [{ slug: 'series-a' }],
    changedFields: ['content'],
  });

  assert.deepEqual(
    new Set(plan.cdnPagePaths),
    new Set(['/2026/07/31/old-title', '/rss.xml', '/collections/series-a']),
  );
  assert.equal(plan.cdnPagePaths.includes('/'), false);
  assert.equal(plan.cdnPagePaths.includes('/tags/old%2Ftag'), false);
  assert.equal(plan.cdnPagePaths.includes('/categories/old%20category'), false);
});

test('identity and taxonomy updates include both old and new relationships', () => {
  const before = post();
  const after = post({
    title: 'new-title',
    path: '/2026/08/01/new-title',
    date: '2026-08-01T00:00:00.000Z',
    tags: ['new tag', 'shared'],
    category: 'new category',
    updated: '2026-07-31T08:02:00.000Z',
  });
  const plan = collectPostCacheImpact({
    kind: 'update',
    before,
    after,
    beforeCollections: [{ slug: 'old-series' }],
    afterCollections: [{ slug: 'new-series' }],
    changedFields: ['title', 'path', 'date', 'tags', 'category', 'collections'],
  });

  for (const path of [
    '/2026/07/31/old-title',
    '/2026/08/01/new-title',
    '/',
    '/archives',
    '/rss.xml',
    '/sitemap.xml',
    '/tags/old%2Ftag',
    '/tags/new%20tag',
    '/categories/old%20category',
    '/categories/new%20category',
    '/collections/old-series',
    '/collections/new-series',
  ]) {
    assert.ok(plan.cdnPagePaths.includes(path), `missing ${path}`);
  }
  assert.equal(
    plan.warmupTargets.find((target) => target.path === before.path)?.expectedVisibility,
    'absent',
  );
  assert.equal(
    plan.warmupTargets.find((target) => target.path === before.path)?.expectedPostId,
    after.id,
  );
});

test('hide and delete retain the old detail path and old relationships', () => {
  const before = post();
  const after = post({ hide: '1', updated: '2026-07-31T08:03:00.000Z' });
  const plan = collectPostCacheImpact({
    kind: 'update',
    before,
    after,
    beforeCollections: [{ slug: 'old-series' }],
    afterCollections: [{ slug: 'old-series' }],
    changedFields: ['hide'],
  });

  assert.ok(plan.cdnPagePaths.includes(before.path));
  assert.ok(plan.cdnPagePaths.includes('/collections/old-series'));
  assert.ok(plan.cdnPagePaths.includes('/tags/old%2Ftag'));
  assert.equal(
    plan.warmupTargets.find((target) => target.path === before.path)?.expectedVisibility,
    'absent',
  );
  assert.ok(plan.nextTags.includes('collection-list'));
  assert.ok(plan.nextTags.includes('collections'));
  assert.ok(plan.cdnPagePaths.includes('/collections'));
  assert.ok(plan.cdnPagePaths.includes('/'));
});

test('editing an already hidden or deleted post has no public cache impact', () => {
  for (const before of [post({ hide: '1' }), post({ is_delete: 1 })]) {
    const plan = collectPostCacheImpact({
      kind: 'update',
      before,
      after: post({ ...before, content: 'edited in private state' }),
      changedFields: ['content'],
    });
    assert.deepEqual(plan.nextTags, []);
    assert.deepEqual(plan.nextPaths, []);
    assert.deepEqual(plan.cdnPagePaths, []);
  }
});

test('likes, visitors and internal RAG updates have no public cache impact', () => {
  for (const field of ['likes', 'visitors', 'rag_status']) {
    const plan = collectPostCacheImpact({
      kind: 'update',
      before: post(),
      after: post({ likes: 1 }),
      changedFields: [field],
    });
    assert.deepEqual(plan.cdnPagePaths, []);
    assert.deepEqual(plan.nextTags, []);
  }
});

test('SEO indexing updates refresh all public discovery surfaces', () => {
  const before = post({ seo_indexable: true });
  const after = post({ seo_indexable: false });
  const plan = collectPostCacheImpact({
    kind: 'update',
    before,
    after,
    beforeCollections: [{ slug: 'series-a' }],
    afterCollections: [{ slug: 'series-a' }],
    changedFields: ['seo_indexable'],
  });

  for (const path of [
    before.path,
    '/sitemap.xml',
    '/tags/old%2Ftag',
    '/categories/old%20category',
    '/collections/series-a',
  ]) {
    assert.ok(plan.cdnPagePaths.includes(path), `missing ${path}`);
  }
  for (const path of ['/', '/archives', '/rss.xml', '/tags', '/categories', '/collections']) {
    assert.ok(plan.cdnPagePaths.includes(path), `missing ${path}`);
  }
});

test('content update still refreshes RSS when the request also carries SEO state', () => {
  const before = post();
  const after = post({ content: 'new content', seo_indexable: false });
  const plan = collectPostCacheImpact({
    kind: 'update',
    before,
    after,
    beforeCollections: [{ slug: 'series-a' }],
    afterCollections: [{ slug: 'series-a' }],
    changedFields: ['content', 'seo_indexable'],
  });

  assert.ok(plan.cdnPagePaths.includes('/rss.xml'));
  assert.ok(plan.cdnPagePaths.includes('/sitemap.xml'));
  assert.ok(plan.nextTags.includes('collection'));
});

test('collection membership and sorting share the complete public range', () => {
  const visible = post();
  const hidden = post({ id: 2, path: '/hidden', hide: '1' });
  for (const membershipChanged of [true, false]) {
    const plan = collectCollectionCacheImpact({
      collectionSlug: 'series',
      posts: [visible, hidden],
      membershipChanged,
    });
    assert.deepEqual(
      new Set(plan.cdnPagePaths),
      new Set(['/collections/series', '/collections', '/', visible.path]),
    );
  }
});

test('deploy mapping handles route families, static assets and full-site fallback', () => {
  const catalog = {
    postPaths: ['/2026/07/31/post'],
    tagNames: ['Next.js'],
    categoryNames: ['Web'],
    collectionSlugs: ['series'],
  };
  const precise = collectDeployCacheImpact([
    'src/app/archives/page.tsx',
    'public/logo.svg',
    'src/app/api/admin/route.ts',
    'docs/cache.md',
  ], catalog);
  assert.deepEqual(precise.cdnPagePaths, ['/archives']);
  assert.deepEqual(precise.cdnAssetUrls, ['/logo.svg']);
  assert.equal(precise.cdnFullSite, false);

  const family = collectDeployCacheImpact(['src/app/[year]/[month]/[date]/[title]/page.tsx'], catalog);
  assert.deepEqual(family.cdnPagePaths, catalog.postPaths);

  const migration = collectDeployCacheImpact(['src/proxy.ts'], {
    ...catalog, postPaths: ['/post/post'], legacyPostPaths: catalog.postPaths,
  });
  for (const path of ['/post/post', ...catalog.postPaths, '/', '/rss.xml', '/sitemap.xml', '/collections/series']) {
    assert.ok(migration.cdnPagePaths.includes(path));
  }

  const fallback = collectDeployCacheImpact(['src/components/SharedPublicShell.tsx'], catalog);
  assert.equal(fallback.cdnFullSite, true);
  assert.ok(fallback.cdnPagePaths.includes('/'));
});

test('plan normalization deduplicates and canonicalizes all path targets', () => {
  const plan = normalizeCacheImpactPlan({
    source: 'post',
    nextTags: ['post', 'post'],
    nextPaths: ['/a/', '/a'],
    warmupTargets: [{ path: '/a/' }, { path: '/a', expectedVisibility: 'visible' }],
    cdnPagePaths: ['/a/', '/a'],
    cdnAssetUrls: ['/logo.svg', '/logo.svg'],
  });
  assert.deepEqual(plan.nextTags, ['post']);
  assert.deepEqual(plan.nextPaths, ['/a']);
  assert.deepEqual(plan.cdnPagePaths, ['/a']);
  assert.deepEqual(plan.cdnAssetUrls, ['/logo.svg']);
  assert.deepEqual(plan.warmupTargets, [{ path: '/a', expectedVisibility: 'visible' }]);
});

test('CDN classification uses exact URLs for concrete pages and assets', () => {
  const previousSiteUrl = process.env.CDN_SITE_URL;
  process.env.CDN_SITE_URL = 'https://www.example.cn';
  try {
    assert.deepEqual(classifyTencentCdnTargets({
      cdnPagePaths: ['/', '/rss.xml', '/article'],
      cdnAssetUrls: ['/logo.svg', 'https://static.example.cn/image.png'],
    }), {
      urlTargets: [
        'https://www.example.cn/logo.svg',
        'https://static.example.cn/image.png',
        'https://www.example.cn/',
        'https://www.example.cn/rss.xml',
        'https://www.example.cn/article',
      ],
      pathTargets: [],
    });
  } finally {
    if (previousSiteUrl === undefined) delete process.env.CDN_SITE_URL;
    else process.env.CDN_SITE_URL = previousSiteUrl;
  }
});

test('origin validation retries only failed paths and purges verified paths', async () => {
  const plan: CacheImpactPlan = {
    source: 'post',
    nextTags: [],
    nextPaths: [],
    warmupTargets: [
      { path: '/fresh', verifyRenderMarker: true },
      { path: '/stale', verifyRenderMarker: true },
    ],
    cdnPagePaths: ['/fresh', '/stale'],
    cdnAssetUrls: [],
  };
  const purged: string[] = [];
  const delays: number[] = [];
  const prepare = createCacheRefreshQueue({
    fetchOrigin: (async (url: string | URL | Request) => {
      const path = new URL(String(url)).pathname;
      const renderedAt = path === '/fresh' || delays.length === 3
        ? '2099-01-01 00:00:00'
        : '2020-01-01 00:00:00';
      return new Response(
        `<html><head><meta name="next-rendered-at" content="${renderedAt}"></head></html>`,
        { status: 200 },
      );
    }) as typeof fetch,
    purge: async (input) => {
      purged.push(...input.cdnPagePaths);
    },
    wait: async (ms) => { delays.push(ms); },
  });
  await prepare(plan, Date.now())();
  assert.deepEqual(delays, [1000, 3000, 10_000]);
  assert.deepEqual(purged, ['/fresh', '/stale']);
});

test('cover and description edits refresh the article cards and affiliated lists', () => {
  const before = post();
  for (const field of ['cover', 'description'] as const) {
    const plan = collectPostCacheImpact({
      kind: 'update',
      before,
      after: post({ [field]: 'new' }),
      changedFields: [field],
    });
    for (const path of ['/', before.path, '/tags/old%2Ftag', '/categories/old%20category']) {
      assert.ok(plan.nextPaths.includes(path));
      assert.ok(plan.cdnPagePaths.includes(path));
    }
    assert.ok(plan.nextTags.includes('home'));
  }
});

test('deployment warms entries and collections before the ordered and deduplicated articles', () => {
  const items = (first: number, length: number) => Array.from({ length }, (_, index) => {
    const id = first + index;
    return { id, path: `/2026/07/31/${id}` };
  });
  const [entries, collections, articles] = buildDeployWarmupStages(items(1, 30), [
    { slug: '合集', articles: items(29, 22) },
    { slug: 'series-2', articles: items(100, 21) },
  ], 20);
  assert.deepEqual(entries, ['/', '/archives', '/collections', '/categories', '/tags']);
  assert.deepEqual(collections, ['/collections/%E5%90%88%E9%9B%86', '/collections/series-2']);
  assert.deepEqual(articles, [...items(1, 48), ...items(100, 20)].map(({ path }) => path));
});

test('a consecutive save replaces an in-flight warmup and checks the latest same-second fingerprint', async () => {
  const first = post({ content: 'first' });
  const second = post({ content: 'second' });
  assert.equal(first.updated, second.updated);
  assert.notEqual(getPostCacheVersion(first), getPostCacheVersion(second));

  let current = first;
  let read = 0;
  const started = Promise.withResolvers<void>();
  const release = Promise.withResolvers<void>();
  const purged: string[] = [];
  const prepare = createCacheRefreshQueue({
    getPost: async () => current,
    fetchOrigin: async () => {
      const snapshot = current;
      if (++read === 1) {
        started.resolve();
        await release.promise;
      }
      return new Response(
        `<meta name="next-rendered-at" data-rendered-at-ms="1000"><meta name="post-cache-debug" data-post-id="1" data-post-cache-version="${getPostCacheVersion(snapshot)}">`,
      );
    },
    purge: async (_plan, options) => { purged.push(options?.revision ?? ''); },
  });
  const impact = (after: SerializedPost) => {
    const plan = collectPostCacheImpact({ kind: 'update', before: post(), after, changedFields: ['content'] });
    return { ...plan, cdnPagePaths: [after.path] };
  };
  const oldRefresh = prepare(impact(first), 500)();
  await started.promise;
  current = second;
  const newRefresh = prepare(impact(second), 501)();
  release.resolve();
  await Promise.all([oldRefresh, newRefresh]);
  assert.equal(purged.length, 1);
  assert.ok(purged[0].endsWith(`:visible::${getPostCacheVersion(second)}`));
});

test('hide purges the URL only after the source stops returning the article', async () => {
  const before = post();
  const after = post({ hide: '1' });
  const plan = collectPostCacheImpact({ kind: 'update', before, after, changedFields: ['hide'] });
  let responses = 0;
  let purgeAt = 0;
  const prepare = createCacheRefreshQueue({
    getPost: async () => after,
    fetchOrigin: async () => new Response('article', { status: ++responses === 1 ? 200 : 404 }),
    purge: async () => { purgeAt = responses; },
    wait: async () => {},
  });
  await prepare({ ...plan, cdnPagePaths: [before.path] }, 500)();
  assert.equal(purgeAt, 2);
});

test('a renamed article verifies the canonical response before purging the old URL', async () => {
  const before = post();
  const after = post({ path: '/2026/07/31/renamed', title: 'renamed' });
  const plan = collectPostCacheImpact({ kind: 'update', before, after, changedFields: ['path', 'title'] });
  const requested: string[] = [];
  const purged: string[] = [];
  const prepare = createCacheRefreshQueue({
    getPost: async () => after,
    fetchOrigin: async (url) => {
      const path = new URL(String(url)).pathname;
      requested.push(path);
      if (path === before.path) return new Response(null, { status: 308, headers: { Location: after.path } });
      const version = getPostCacheVersion(requested.length === 2 ? before : after);
      return new Response(
        `<meta name="next-rendered-at" data-rendered-at-ms="1000"><meta name="post-cache-debug" data-post-id="1" data-post-cache-version="${version}">`,
      );
    },
    purge: async ({ cdnPagePaths }) => { purged.push(...cdnPagePaths); },
    wait: async () => { assert.deepEqual(purged, []); },
  });
  await prepare({ ...plan, cdnPagePaths: [before.path] }, 500)();
  assert.deepEqual(requested, [before.path, after.path, before.path, after.path]);
  assert.deepEqual(purged, [before.path]);
});
