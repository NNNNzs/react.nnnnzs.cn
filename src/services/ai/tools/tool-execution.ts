import type { StructuredTool, ToolRunnableConfig } from '@langchain/core/tools';
import type { agentToolPolicy } from './tool-policy';

type Policy = ReturnType<typeof agentToolPolicy>;
const transientErrors = new Set(['ECONNRESET', 'ETIMEDOUT', 'EAI_AGAIN', 'P1001', 'P2024']);

/** 单次工具调用的总时限涵盖重试。业务拒绝、外部调用、提案和取消均不重试。 */
export async function executeWithPolicy<T>(
  policy: Policy,
  parent: AbortSignal | undefined,
  invoke: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  parent?.throwIfAborted();
  const deadline = new AbortController();
  const signal = parent ? AbortSignal.any([parent, deadline.signal]) : deadline.signal;
  const timeout = setTimeout(() => deadline.abort(new DOMException('工具执行超时', 'TimeoutError')), policy.timeoutMs);
  let rejectAbort: () => void;
  const aborted = new Promise<never>((_, reject) => {
    rejectAbort = () => reject(signal.reason);
    signal.addEventListener('abort', rejectAbort, { once: true });
  });
  try {
    for (let attempt = 0; ; attempt++) {
      signal.throwIfAborted();
      try {
        const result = await Promise.race([invoke(signal), aborted]);
        signal.throwIfAborted();
        return result;
      } catch (error) {
        signal.throwIfAborted();
        if (attempt || policy.effect !== 'read' || policy.retry !== 'safe'
          || !(error instanceof Error) || !('code' in error) || !transientErrors.has(String(error.code))) {
          throw error;
        }
      }
    }
  } finally {
    clearTimeout(timeout);
    signal.removeEventListener('abort', rejectAbort!);
  }
}

// 多个场景共享同一工具和策略，保留原始 schema、工具类型与回调，不修改源实例。
const wrappers = new WeakMap<StructuredTool, StructuredTool>();
export function guardedTool(tool: StructuredTool, policy: Policy): StructuredTool {
  const cached = wrappers.get(tool);
  if (cached) return cached;
  const invoke = (input: Parameters<StructuredTool['invoke']>[0], config?: ToolRunnableConfig) =>
    executeWithPolicy(policy, config?.signal, signal => tool.invoke(input, { ...config, signal }));
  const wrapped = new Proxy(tool, {
    get(target, key, receiver) {
      return key === 'invoke' ? invoke : Reflect.get(target, key, receiver);
    },
  });
  wrappers.set(tool, wrapped);
  wrappers.set(wrapped, wrapped);
  return wrapped;
}
