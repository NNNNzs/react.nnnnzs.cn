import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import { revalidatePath, revalidateTag } from 'next/cache';
import { after } from 'next/server';
import type { SerializedPost } from '@/dto/post.dto';
import { normalizeCacheImpactPlan, publicRoute, type CacheImpactPlan, type WarmupTarget } from '@/lib/cache-impact';
import { isPublicPost } from '@/lib/post-visibility';
import { getPostCacheVersion } from '@/lib/post-cache-version';
import { purgeTencentCdn } from '@/services/tencent-cdn';

const RETRY_DELAYS = [1000, 3000, 10_000];
const RENDERED_META = /<meta\b[^>]*\bname=["']next-rendered-at["'][^>]*>/i;
const POST_META = /<meta\b[^>]*\bname=["']post-cache-debug["'][^>]*>/i;

function originUrl(path: string, base = process.env.CACHE_ORIGIN_URL || `http://127.0.0.1:${process.env.PORT || '3000'}`): URL {
  const origin = new URL(base);
  const url = new URL(`/${path.replace(/^\/+/, '')}`, origin);
  if (url.origin !== origin.origin) throw new Error('无效的预热路径');
  return url;
}

export function requestCacheOrigin(path: string, fetchOrigin = fetch, signal?: AbortSignal, origin?: string, timeoutMs = 10_000) {
  const timeout = AbortSignal.timeout(timeoutMs);
  return fetchOrigin(originUrl(path, origin), {
    cache: 'no-store',
    redirect: 'manual',
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    headers: { 'Cache-Control': 'no-cache', 'X-Cache-Warmup': '1' },
  });
}

async function verifyOrigin(target: WarmupTarget, scheduledAt: number, fetchOrigin: typeof fetch) {
  const response = await requestCacheOrigin(target.path, fetchOrigin);
  if (target.expectedVisibility === 'absent') {
    await response.body?.cancel();
    if (response.status === 404) return;
    const location = response.headers.get('location');
    if (target.expectedRedirect && location && [301, 302, 307, 308].includes(response.status) &&
        new URL(location, originUrl(target.path)).href === originUrl(target.expectedRedirect).href) {
      return verifyOrigin({ ...target, path: target.expectedRedirect, expectedVisibility: 'visible' }, scheduledAt, fetchOrigin);
    }
    throw new Error(`旧路径仍未返回预期的 404 或重定向（HTTP ${response.status}）`);
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new Error(`源站响应 HTTP ${response.status}`);
  }

  const html = await response.text();
  if (target.verifyRenderMarker === false || target.path.endsWith('.xml')) return;
  const renderedMeta = html.match(RENDERED_META)?.[0];
  const epoch = renderedMeta?.match(/\bdata-rendered-at-ms=["'](\d+)["']/)?.[1];
  const date = renderedMeta?.match(/\bcontent=["']([^"']+)["']/)?.[1];
  const renderedAt = epoch ? Number(epoch) : Date.parse(`${date?.replace(' ', 'T')}+08:00`);
  if (!(renderedAt >= scheduledAt - (epoch ? 0 : 2000))) throw new Error('源站仍为旧渲染结果');

  const postMeta = html.match(POST_META)?.[0];
  const postId = postMeta?.match(/\bdata-post-id=["'](\d+)["']/)?.[1];
  if (target.expectedPostId !== undefined && Number(postId) !== target.expectedPostId) {
    throw new Error('源站文章 ID 不符合预期');
  }
  const version = postMeta?.match(/\bdata-post-cache-version=["']([a-f0-9]{64})["']/)?.[1];
  if (target.expectedPostVersion && version !== target.expectedPostVersion) {
    throw new Error('源站文章版本不符合预期');
  }
}

async function readPost(id: number) {
  const { getPostByIdIncludingDeleted } = await import('@/services/post');
  return getPostByIdIncludingDeleted(id);
}

function currentTarget(target: WarmupTarget, post: SerializedPost | null): WarmupTarget {
  if (!post || !isPublicPost(post)) return { ...target, expectedVisibility: 'absent', expectedRedirect: undefined };
  const canonicalPath = publicRoute.post(post.path);
  const samePath = originUrl(canonicalPath).href === originUrl(target.path).href;
  return {
    ...target,
    expectedVisibility: samePath ? 'visible' : 'absent',
    expectedRedirect: samePath ? undefined : canonicalPath,
    expectedPostVersion: getPostCacheVersion(post),
  };
}

function isRetryableCdnError(error: unknown) {
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
  return !/^(?:AuthFailure|UnauthorizedOperation|InvalidParameter|MissingParameter|UnsupportedOperation|LimitExceeded\.CdnPurgeExceed)/.test(code)
    && !(error instanceof Error && error.message.startsWith('腾讯云 CDN 配置缺失'));
}

interface CacheRefreshDependencies {
  fetchOrigin?: typeof fetch;
  purge?: typeof purgeTencentCdn;
  getPost?: typeof readPost;
  wait?: (milliseconds: number) => Promise<unknown>;
}

type RefreshJob = { target: WarmupTarget; scheduledAt: number; revision: string; source: CacheImpactPlan['source'] };

export function createCacheRefreshQueue({
  fetchOrigin = fetch, purge = purgeTencentCdn, getPost = readPost, wait = delay,
}: CacheRefreshDependencies = {}) {
  const pending = new Map<string, RefreshJob>();
  let chain = Promise.resolve();

  async function runAttempt(job: RefreshJob) {
    const { path, expectedPostId } = job.target;
    if (pending.get(path) !== job) return;
    let revision = job.revision;
    let stage = 'origin';
    try {
      const target = expectedPostId === undefined ? job.target : currentTarget(job.target, await getPost(expectedPostId));
      if (job.source === 'post' && expectedPostId !== undefined) {
        revision = `${target.expectedVisibility}:${target.expectedRedirect ?? ''}:${target.expectedPostVersion ?? expectedPostId}`;
      }
      if (pending.get(path) !== job) return;
      await verifyOrigin(target, job.scheduledAt, fetchOrigin);
      if (pending.get(path) !== job) return;
      stage = 'cdn';
      // 两次写入之间可能已有边缘节点回源，即使最新内容恢复成以前的指纹也需要再次刷新。
      await purge({ cdnPagePaths: [path], cdnAssetUrls: [] }, { revision: `${job.revision}:${revision}` });
    } catch (error) {
      return { stage, revision, error, retryable: stage !== 'cdn' || isRetryableCdnError(error) };
    }
  }

  async function runJob(job: RefreshJob) {
    const { path } = job.target;
    try {
      for (let attempt = 0; pending.get(path) === job; attempt++) {
        const result = chain.then(() => runAttempt(job));
        chain = result.then(() => {}, () => {});
        const failure = await result;
        if (!failure || pending.get(path) !== job) break;
        const retryDelay = RETRY_DELAYS[attempt];
        if (!failure.retryable || retryDelay === undefined) {
          console.error('[缓存刷新] 路径待核验', { path, attempts: attempt + 1, ...failure });
          break;
        }
        await wait(retryDelay);
      }
    } finally {
      if (pending.get(path) === job) pending.delete(path);
    }
  }

  return (plan: CacheImpactPlan, scheduledAt: number) => {
    // 在请求结束前登记最新版，阻止之前的后台请求在校验后继续提交旧版本。
    const revision = randomUUID();
    const paths = new Set(plan.cdnPagePaths);
    const jobs = plan.warmupTargets.filter(({ path }) => paths.has(path)).map((target) => {
      const job = { target, scheduledAt, revision, source: plan.source };
      pending.set(target.path, job);
      return job;
    });
    return () => Promise.all(jobs.map(runJob)).then(() => {});
  };
}

const queueKey = Symbol.for('nnnnzs.public-cache-refresh');
const runtime = globalThis as typeof globalThis & { [queueKey]?: ReturnType<typeof createCacheRefreshQueue> };

export function scheduleCacheImpact(input: CacheImpactPlan): void {
  const plan = normalizeCacheImpactPlan(input);
  try {
    for (const tag of plan.nextTags) revalidateTag(tag, { expire: 0 });
    for (const path of plan.nextPaths) revalidatePath(path);
  } catch (error) {
    console.error('[缓存刷新] 无法提交 Next.js 失效', error);
    return;
  }
  if (!plan.cdnPagePaths.length) return;

  runtime[queueKey] ??= createCacheRefreshQueue();
  const run = runtime[queueKey](plan, Date.now());
  try {
    after(run);
  } catch (error) {
    console.error('[缓存刷新] 无法登记后台刷新', error);
    // 不保留得不到运行机会的任务。
    setImmediate(() => { void run().catch(console.error); });
  }
}

export async function executeDeployCacheImpact(plan: CacheImpactPlan): Promise<void> {
  // 发布已切换到健康的新构建。未预热的 URL 被清除后，首次回源时生成。
  await purgeTencentCdn(plan, {
    revision: randomUUID(),
    submit: async (request) => {
      for (const retryDelay of RETRY_DELAYS) {
        try {
          return await request();
        } catch (error) {
          if (!isRetryableCdnError(error)) throw error;
          await delay(retryDelay);
        }
      }
      return request();
    },
  });
}
