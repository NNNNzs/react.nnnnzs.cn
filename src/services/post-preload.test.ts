import assert from 'node:assert/strict';
import test from 'node:test';
import { resolvePreloadConfig } from '@/lib/post-preload-config';
import { getPreloadPosts } from './post-preload';
import { runWarmupStages } from './warmup';

test('系统配置按启用状态读取，保留零值，非法或缺失值回退默认值', () => {
  const settings = resolvePreloadConfig({
    BUILD_PREGENERATE_RECENT_POSTS: { status: 1, value: '0' },
    BUILD_PREGENERATE_HOT_POSTS: { status: 1, value: '10000' },
    WARMUP_RECENT_POSTS: { status: 1, value: '50' },
    WARMUP_HOT_POSTS: { status: 0, value: '100' },
    WARMUP_COLLECTION_LIMIT: { status: 1, value: '4' },
    WARMUP_COLLECTION_POSTS: { status: 1, value: '0' },
    WARMUP_CONCURRENCY: { status: 1, value: '2.5' },
    WARMUP_TIMEOUT_MS: { status: 1, value: '5000' },
  });
  assert.deepEqual(settings.build, { recentCount: 0, hotCount: 5 });
  assert.deepEqual(settings.warmup, {
    recentCount: 50, hotCount: 30, collectionLimit: 4, collectionPosts: 0, concurrency: 3, timeoutMs: 5000,
  });
  assert.equal(resolvePreloadConfig({}).warmup.timeoutMs, 10000);
});

test('最近优先，按 ID 和固定链接去重，排除无效 slug', async () => {
  const posts = await getPreloadPosts('build', { recentCount: 2, hotCount: 5 }, async (order, take) => {
    if (order === 'date') {
      assert.equal(take, 2);
      return [{ id: 1, slug: 'first' }, { id: 2, slug: 'second' }];
    }
    assert.equal(take, 5);
    return [
      { id: 2, slug: 'renamed' }, { id: 3, slug: 'first' },
      { id: 4, slug: '123' }, { id: 5, slug: null }, { id: 6, slug: 'last' },
    ];
  });
  assert.deepEqual(posts.map(({ path }) => path), ['/post/first', '/post/second', '/post/last']);
  assert.deepEqual(await getPreloadPosts('build', { recentCount: 0, hotCount: 0 }, async () => {
    throw new Error('关闭预生成时不应查询数据库');
  }), []);
});

test('模拟增加 1000 篇历史文章后候选上限保持不变', async () => {
  for (const count of [100, 1100]) {
    const rows = Array.from({ length: count }, (_, id) => ({ id, slug: 'post-' + id }));
    const posts = await getPreloadPosts('build', resolvePreloadConfig({}).build, async (order, take) =>
      order === 'date' ? rows.slice(-take) : rows.slice(0, take));
    assert.equal(posts.length, 10);
  }
});

test('按阶段预热，核验旧链接，单页失败不中断，核心失败单列', async () => {
  const calls: string[] = [];
  const result = await runWarmupStages({
    concurrency: 2, timeoutMs: 5000,
    stages: [['/', '/tags'], ['/post/new', '/post/bad'], ['/old']],
    destinations: new Map([['/old', '/post/new']]),
    signal: new AbortController().signal, startedAt: Date.now(),
    fetchOrigin: async (input, init) => {
      const url = new URL(String(input));
      assert.equal(url.hostname, '127.0.0.1');
      assert.equal(init?.redirect, 'manual');
      calls.push(url.pathname);
      if (url.pathname === '/tags') throw new Error('模拟超时');
      if (url.pathname === '/old') return new Response(null, { status: 308, headers: { Location: '/post/new' } });
      return new Response('', { status: url.pathname === '/post/bad' ? 500 : 200 });
    },
  });
  assert.deepEqual(calls, ['/', '/tags', '/post/new', '/post/bad', '/old']);
  assert.deepEqual(result.coreFailures, ['/tags']);
  assert.deepEqual(result.failed, ['/tags', '/post/bad']);
  assert.equal(result.succeeded, 3);
  assert.equal(result.successRate, 0.6);
  assert.equal(result.skipped, 0);
});

test('总预算耗尽时剩余路径计为未执行', async () => {
  const result = await runWarmupStages({
    concurrency: 2, timeoutMs: 5000,
    stages: [['/'], ['/post/test']], destinations: new Map(),
    signal: AbortSignal.abort(), startedAt: Date.now(),
  });
  assert.equal(result.skipped, 2);
  assert.equal(result.timedOut, true);
  assert.deepEqual(result.coreFailures, ['/']);
});
