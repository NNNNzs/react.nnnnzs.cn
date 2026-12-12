import { requestCacheOrigin } from '@/services/cache-refresh';
import { boundedInteger } from '@/services/post-preload';

interface WarmupOptions {
  stages: string[][];
  destinations: Map<string, string>;
  signal: AbortSignal;
  startedAt: number;
  fetchOrigin?: typeof fetch;
}

/** 先完成核心页，再按阶段消费剩余预算。单个失败不阻塞后续 URL。 */
export async function runWarmupStages({
  stages, destinations, signal, startedAt, fetchOrigin = fetch,
}: WarmupOptions) {
  const origin = `http://127.0.0.1:${process.env.PORT || '3000'}`;
  const concurrency = boundedInteger(process.env.WARMUP_CONCURRENCY, 3, 1, 16);
  const timeoutMs = boundedInteger(process.env.WARMUP_TIMEOUT_MS, 10_000, 1, 60_000);
  const planned = stages.reduce((count, paths) => count + paths.length, 0);
  const coreFailures = new Set(stages[0]);
  const failed: string[] = [];
  let succeeded = 0;

  for (const paths of stages) {
    if (signal.aborted) break;
    let next = 0;
    const worker = async () => {
      while (!signal.aborted && next < paths.length) {
        const path = paths[next++];
        try {
          const response = await requestCacheOrigin(path, fetchOrigin, signal, origin, timeoutMs);
          await response.arrayBuffer();
          const destination = destinations.get(path);
          const location = response.headers.get('Location');
          const valid = destination
            ? response.status === 308 && location && new URL(location, origin).pathname === destination
            : response.ok;
          if (valid) {
            succeeded++;
            coreFailures.delete(path);
          } else failed.push(path);
        } catch {
          failed.push(path);
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(concurrency, paths.length) }, worker));
  }

  const result = {
    planned, succeeded, failed, skipped: planned - succeeded - failed.length,
    successRate: planned ? succeeded / planned : 1,
    coreFailures: [...coreFailures], timedOut: signal.aborted,
    concurrency, timeoutMs, durationMs: Date.now() - startedAt,
  };
  if (coreFailures.size) console.warn('[部署源站预热] 核心页面失败或超时', result.coreFailures);
  console.info('[部署源站预热]', result);
  return result;
}
