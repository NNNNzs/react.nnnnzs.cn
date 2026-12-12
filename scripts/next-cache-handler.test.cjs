const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const { mkdirSync, mkdtempSync, rmSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { test } = require('node:test');

const route = '/post/zhong-wen-wen-zhang';
const childScript = `
  const assert = require('node:assert/strict');
  const fs = require('node:fs/promises');
  const { IncrementalCache } = require('next/dist/server/lib/incremental-cache');
  const { NEXT_CACHE_IMPLICIT_TAG_ID } = require('next/dist/lib/constants');
  const { encodeCacheTag } = require('next/dist/server/lib/encode-cache-tag');
  const [serverDistDir, route, action] = process.argv.slice(1);
  const createCache = () => new IncrementalCache({
    fs, serverDistDir, requestHeaders: {}, flushToDisk: true,
    CurCacheHandler: require('./next-cache-handler.cjs'),
    getPrerenderManifest: () => ({
      routes: {}, dynamicRoutes: {}, notFoundRoutes: [], preview: { previewModeId: 'test' },
    }),
  });
  const context = { kind: 'APP_PAGE', isFallback: false };
  const cacheControl = { revalidate: 3600 };
  const article = {
    kind: 'APP_PAGE', status: 200, headers: {},
    rscData: Buffer.from('rsc'),
    segmentData: new Map([['page', Buffer.from('segment')]]),
    html: '<meta name="post-cache-debug" data-post-id="1" data-post-cache-version="' + 'a'.repeat(64) + '">',
  };
  const implicitTag = encodeCacheTag(NEXT_CACHE_IMPLICIT_TAG_ID + route);
  async function main() {
    const cache = createCache();
    if (action.startsWith('built-')) {
      let checks = 0;
      globalThis[Symbol.for('nnnnzs.verify-built-post')] = async (id, path, version) => {
        checks++;
        assert.deepEqual([id, path, version], [1, route, 'a'.repeat(64)]);
        return action !== 'built-changed';
      };
      await fs.mkdir(serverDistDir + '/app/post', { recursive: true });
      const file = serverDistDir + '/app' + route;
      await fs.writeFile(file + '.html', article.html);
      await fs.writeFile(file + '.rsc', article.rscData);
      if (action === 'built-changed' || action === 'built-invalidated') {
        assert.equal(await cache.get(route, context), null);
        assert.equal(checks, action === 'built-changed' ? 1 : 0);
        return;
      }
      assert.equal((await cache.get(route, context)).value.html, article.html);
      assert.deepEqual((await createCache().get(route, context)).value.rscData, article.rscData);
      assert.equal(checks, 1);
      await cache.revalidateTag(['post:1'], { expire: 0 });
      assert.equal(await cache.get(route, context), null);
      return;
    }
    if (action === 'write') {
      assert.equal(await cache.get(route, context), null);
      await cache.set(route, article, { cacheControl });
      return;
    }
    if (action === 'read') {
      const entry = await cache.get(route, context);
      assert.deepEqual(entry.cacheControl, cacheControl);
      assert.equal(entry.isStale, undefined);
      assert.deepEqual(entry.value.rscData, article.rscData);
      assert.deepEqual(entry.value.segmentData, article.segmentData);
      return;
    }
    if (action === 'invalidate') {
      await cache.revalidateTag([implicitTag], { expire: 0 });
    }
    if (action === 'race') {
      await cache.get(route, context);
      await createCache().revalidateTag(['post:1'], { expire: 0 });
      await cache.set(route, article, { cacheControl });
    }
    if (action === 'write-negative') {
      await cache.get(route, context);
      await cache.set(route, { ...article, status: 404 }, { cacheControl });
    }
    if (action === 'interrupt') {
      await cache.get(route, context);
      process.exit(1);
    }
    if (action === 'stop') {
      await cache.get(route, context);
      process.exit(143);
    }
    if (action === 'fail-invalidations') {
      assert.ok(await cache.get(route, context));
      await fs.mkdir(process.env.NEXT_ISR_CACHE_DIR + '/build-1/invalidations.json');
      await cache.revalidateTag([implicitTag], { expire: 0 });
    }
    assert.equal(await cache.get(route, context), null);
  }
  main().catch((error) => { console.error(error); process.exitCode = 1; });
`;

function fixture(t) {
  const directory = mkdtempSync(path.join(tmpdir(), 'next-article-cache-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const serverDir = path.join(directory, 'next', 'server');
  const volume = path.join(directory, 'volume');
  mkdirSync(serverDir, { recursive: true });
  const buildIdFile = path.join(serverDir, '..', 'BUILD_ID');
  writeFileSync(buildIdFile, 'build-1');
  return {
    volume,
    buildIdFile,
    run(action) {
      execFileSync(process.execPath, ['-e', childScript, serverDir, route, action], {
        env: { ...process.env, NEXT_ISR_CACHE_DIR: volume },
      });
    },
  };
}

test('mounted article HTML and RSC retain their ISR lifetime across processes and isolate builds', (t) => {
  const { run, buildIdFile } = fixture(t);
  run('write');
  assert.throws(() => run('stop'), { status: 143 });
  run('read');
  writeFileSync(buildIdFile, 'build-2');
  run('miss');
});

test('persistent path invalidation and render generation reject stale writes', (t) => {
  const { run } = fixture(t);
  run('write');
  run('invalidate');
  run('miss');
  run('race');
  run('miss');
  run('write-negative');
  run('miss');
});

test('an interrupted cache session discards entries whose invalidations may be incomplete', (t) => {
  const { run } = fixture(t);
  run('write');
  assert.throws(() => run('interrupt'), { status: 1 });
  run('miss');
});

test('an unavailable mount leaves the article uncached', (t) => {
  const { run, volume } = fixture(t);
  writeFileSync(volume, 'regular file');
  run('miss');
});

test('failed invalidation persistence disables reads and discards the unsafe namespace on restart', (t) => {
  const { run } = fixture(t);
  run('write');
  run('fail-invalidations');
  run('miss');
});

test('预生成 HTML 与 RSC 首次核对版本，失效或重启后不会恢复旧快照', (t) => {
  const { run } = fixture(t);
  run('built-changed');
  run('built-match');
  run('built-invalidated');
});
