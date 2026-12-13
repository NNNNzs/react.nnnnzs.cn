export const LEASE_MS = 300_000;
export const MAX_ATTEMPTS = 3;
const HEARTBEAT_MS = 60_000;
const STAGE_TIMEOUT_MS = 30 * 60_000;

export class LostIndexLease extends Error {
  constructor() { super('文章索引租约已失效'); }
}

/** 续租不重叠。即使底层依赖忽略取消，也不能继续占用 worker、写后续批次或发布。 */
export async function runWithIndexLease<T>(
  renew: () => Promise<boolean>,
  stage: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const controller = new AbortController();
  const { signal } = controller;
  let renewing = false;
  let stopped = false;
  let expiry = setTimeout(() => controller.abort(new LostIndexLease()), LEASE_MS);
  const deadline = setTimeout(() => controller.abort(new Error('文章索引任务超时')), STAGE_TIMEOUT_MS);
  const heartbeat = setInterval(async () => {
    if (renewing || stopped || signal.aborted) return;
    renewing = true;
    const started = Date.now();
    try {
      if (!await renew()) throw new LostIndexLease();
      if (stopped || signal.aborted) return;
      clearTimeout(expiry);
      // 续租耗时也计入有效期，不能从收到响应时再算五分钟。
      expiry = setTimeout(() => controller.abort(new LostIndexLease()), Math.max(0, LEASE_MS - (Date.now() - started)));
    } catch (error) {
      if (!stopped) controller.abort(error);
    } finally {
      renewing = false;
    }
  }, HEARTBEAT_MS);
  const aborted = new Promise<never>((_, reject) =>
    signal.addEventListener('abort', () => reject(signal.reason), { once: true }));
  try {
    const value = await Promise.race([stage(signal), aborted]);
    signal.throwIfAborted();
    return value;
  } finally {
    stopped = true;
    clearInterval(heartbeat);
    clearTimeout(expiry);
    clearTimeout(deadline);
  }
}
