/* eslint-disable @typescript-eslint/no-require-imports -- Next standalone 与回滚命令共用此 CommonJS 模块。 */
const fs = require('node:fs');
const disk = require('node:fs/promises');
const { createHash, randomUUID } = require('node:crypto');
const path = require('node:path');
const { deserialize, serialize } = require('node:v8');
// Next 16.2 的 standalone 使用同一套缓存控制表。回读未预渲染的路径时须恢复时效。
const FileSystemCache = require('next/dist/server/lib/incremental-cache/file-system-cache').default;
const { SharedCacheControls } = require('next/dist/server/lib/incremental-cache/shared-cache-controls.external');
const { toRoute } = require('next/dist/server/lib/to-route');
const { encodeCacheTag } = require('next/dist/server/lib/encode-cache-tag');
const { NEXT_CACHE_IMPLICIT_TAG_ID, NEXT_CACHE_TAGS_HEADER } = require('next/dist/lib/constants');

const articlePath = /^\/post\/(?=[a-z0-9-]{1,60}$)(?!\d+$)[a-z0-9]+(?:-[a-z0-9]+)*$/;
const articleMarker = /<meta\b[^>]*\bdata-post-id="(\d+)"[^>]*\bdata-post-cache-version="([a-f0-9]{64})"/;
const stores = new Map();
const cacheControls = new SharedCacheControls({ routes: {}, dynamicRoutes: {} });

function buildDirectory(root, buildIdFile) {
  const buildId = fs.readFileSync(buildIdFile, 'utf8').trim();
  if (!/^[A-Za-z0-9_-]+$/.test(buildId)) throw new Error('无效的 Next.js 构建标识');
  return path.resolve(root, buildId);
}

function missing(error) {
  return error?.code === 'ENOENT';
}

async function writeAtomically(file, contents, canCommit = () => true) {
  const temporaryFile = `${file}.${randomUUID()}.tmp`;
  try {
    await disk.writeFile(temporaryFile, contents);
    if (canCommit()) fs.renameSync(temporaryFile, file);
  } finally {
    await disk.unlink(temporaryFile).catch(() => {});
  }
}

function openStore(directory) {
  const active = path.join(directory, '.active');
  const journal = path.join(directory, 'invalidations.json');
  const store = {
    directory, journal, generation: 0, tags: new Map(), verifiedBuildPages: new Map(),
    enabled: false, pending: 0, journalWrite: Promise.resolve(),
  };
  try {
    // 单实例独占。上次进程异常退出时无法确认所有失效都已落盘，重新生成。
    if (fs.existsSync(active)) fs.rmSync(directory, { recursive: true, force: true });
    fs.mkdirSync(directory, { recursive: true });
    fs.writeFileSync(active, '', { flag: 'wx' });
    try {
      const saved = JSON.parse(fs.readFileSync(journal, 'utf8'));
      store.tags = new Map(saved.tags);
      store.generation = saved.generation;
      if (!Number.isSafeInteger(store.generation)) throw new Error('缓存失效记录损坏');
    } catch (error) {
      if (!missing(error)) throw error;
    }
    store.enabled = true;
    process.once('exit', (code) => {
      // Next standalone 处理完 SIGINT/SIGTERM 后分别以 130/143 退出。
      if ([0, 130, 143].includes(code) && store.enabled && store.pending === 0) {
        try {
          fs.unlinkSync(active);
        } catch (error) {
          console.warn('[文章 ISR] 无法结束缓存会话', error);
        }
      }
    });
  } catch (error) {
    console.warn('[文章 ISR] 挂载不可用，按请求渲染', error);
  }
  return store;
}

function getStore(context) {
  const root = process.env.NEXT_ISR_CACHE_DIR;
  if (!root || context.dev || !context.flushToDisk || !context.serverDistDir) return;
  const buildIdFile = path.join(context.serverDistDir, '..', 'BUILD_ID');
  if (!stores.has(buildIdFile)) {
    try {
      stores.set(buildIdFile, openStore(buildDirectory(root, buildIdFile)));
    } catch (error) {
      stores.set(buildIdFile, undefined);
      console.warn('[文章 ISR] 无法识别构建，使用默认缓存', error);
    }
  }
  return stores.get(buildIdFile);
}

function entryFile(store, key) {
  return path.join(store.directory, `${createHash('sha256').update(key).digest('hex')}.cache`);
}

function entryTags(key, value, postId) {
  const header = value.headers?.[NEXT_CACHE_TAGS_HEADER];
  return [...new Set([
    ...(typeof header === 'string' ? header.split(',') : []),
    encodeCacheTag(`${NEXT_CACHE_IMPLICIT_TAG_ID}${key}`),
    `post:${postId}`,
  ])];
}

function wasInvalidated(store, tags, generation) {
  return tags.some((tag) => (store.tags.get(tag)?.generation ?? 0) > generation);
}

class ArticleCacheHandler {
  constructor(context) {
    this.defaultCache = new FileSystemCache(context);
    this.store = getStore(context);
    this.renderGenerations = new Map();
  }

  resetRequestCache() {
    this.renderGenerations.clear();
    this.defaultCache.resetRequestCache();
  }

  async getBuiltPage(key, context) {
    const store = this.store;
    const entry = await this.defaultCache.get(key, context);
    const marker = entry?.value?.html?.match(articleMarker);
    if (!marker || (entry.value.status ?? 200) !== 200) return null;
    const [, id, version] = marker;
    // 镜像内的页面属于第 0 代，不能在文章被隐藏或改名后回退到构建快照。
    const tags = entryTags(key, entry.value, id);
    if (wasInvalidated(store, tags, 0)) return null;
    if (store.verifiedBuildPages.get(key) !== version) {
      const verify = globalThis[Symbol.for('nnnnzs.verify-built-post')];
      if (!verify || !await verify(Number(id), key, version)) return null;
      store.verifiedBuildPages.set(key, version);
    }
    return store.enabled && !wasInvalidated(store, tags, 0) ? entry : null;
  }

  async get(key, context) {
    const store = this.store;
    if (!store || context.kind !== 'APP_PAGE' || !articlePath.test(key)) {
      return this.defaultCache.get(key, context);
    }
    if (!this.renderGenerations.has(key)) this.renderGenerations.set(key, store.generation);
    if (!store.enabled) return null;
    try {
      await store.journalWrite;
      const data = await disk.readFile(entryFile(store, key)).catch((error) => {
        if (missing(error)) return null;
        throw error;
      });
      if (!data) return await this.getBuiltPage(key, context);
      const entry = deserialize(data);
      if (!store.enabled || entry.value?.kind !== 'APP_PAGE' || !entry.cacheControl) return null;
      const newerTags = entry.tags.map((tag) => store.tags.get(tag))
        .filter((tag) => tag && tag.generation > entry.generation);
      if (newerTags.some((tag) => tag.expireAt <= Date.now())) return null;
      cacheControls.set(toRoute(key), entry.cacheControl);
      if (newerTags.length && typeof entry.cacheControl.revalidate === 'number') {
        entry.lastModified = Math.min(entry.lastModified, Date.now() - entry.cacheControl.revalidate * 1000 - 1);
      }
      return entry;
    } catch (error) {
      if (!missing(error)) console.warn('[文章 ISR] 缓存读取失败', { key, error });
      return null;
    }
  }

  async set(key, value, context) {
    const store = this.store;
    // Next 对自定义 handler 跳过此限制，仍为默认 FETCH 缓存保留原有上限。
    if (context.fetchCache && !context.isImplicitBuildTimeCache && JSON.stringify(value).length > 2 * 1024 * 1024) {
      console.warn('[Next缓存] 数据缓存超过 2 MiB，跳过写入', context.fetchUrl || key);
      return;
    }
    if (!store || context.fetchCache || !articlePath.test(key)) {
      return this.defaultCache.set(key, value, context);
    }
    const generation = this.renderGenerations.get(key);
    const postId = typeof value?.html === 'string' && value.html.match(articleMarker)?.[1];
    // 只持久化公开文章的正常响应。错误页、重定向和缺少生成记录的结果按需重新生成。
    if (!store.enabled || generation === undefined || !postId ||
        value.kind !== 'APP_PAGE' || (value.status ?? 200) !== 200 || !context.cacheControl) return;
    const tags = entryTags(key, value, postId);
    if (wasInvalidated(store, tags, generation)) return;

    store.pending++;
    try {
      await writeAtomically(entryFile(store, key), serialize({
        value, lastModified: Date.now(), cacheControl: context.cacheControl, tags, generation,
      }), () => store.enabled && !wasInvalidated(store, tags, generation));
    } catch (error) {
      console.warn('[文章 ISR] 缓存写入失败', { key, error });
    } finally {
      store.pending--;
    }
  }

  async revalidateTag(tags, durations) {
    const fallback = this.defaultCache.revalidateTag(tags, durations);
    const store = this.store;
    const list = Array.isArray(tags) ? tags : [tags];
    if (!store?.enabled || list.length === 0) return fallback;

    const generation = ++store.generation;
    const expireAt = !durations || durations.expire !== undefined
      ? Date.now() + (durations?.expire ?? 0) * 1000
      : Number.MAX_SAFE_INTEGER;
    for (const tag of list) store.tags.set(tag, { generation, expireAt });

    store.pending++;
    store.journalWrite = store.journalWrite.then(async () => {
      if (!store.enabled) return;
      await writeAtomically(store.journal, JSON.stringify({
        generation: store.generation, tags: [...store.tags],
      }));
    }).catch((error) => {
      store.enabled = false;
      console.error('[文章 ISR] 无法持久化失效记录，停用挂载缓存', error);
    }).finally(() => { store.pending--; });
    await Promise.all([fallback, store.journalWrite]);
  }
}

if (require.main === module && process.argv[2] === '--reset-build' && process.env.NEXT_ISR_CACHE_DIR) {
  fs.rmSync(buildDirectory(process.env.NEXT_ISR_CACHE_DIR, '.next/BUILD_ID'), {
    recursive: true,
    force: true,
  });
}

module.exports = ArticleCacheHandler;
