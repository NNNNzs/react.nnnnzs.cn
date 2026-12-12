import { isIP } from 'node:net';
import { NextResponse, type NextRequest } from 'next/server';
import { z } from 'zod';
import { CONTENT_EDIT } from '@/constants/permissions';
import { generDescriptionStream, processAITextStream } from '@/services/ai';
import { acquireEditorQuota, EDITOR_TIMEOUT_MS, type EditorScenario } from './ai-editor-quota';
import { requirePermission } from './permission';
import { getSiteUrl } from './site-url';
import { createStreamResponse } from './stream';

const MAX_BYTES = 96 * 1024;
const textSchema = z.object({
  text: z.string().min(5).max(5000).refine(value => !!value.trim()),
  context: z.string().max(5000).optional(),
  action: z.enum(['refine', 'expand', 'summarize']),
});
const descriptionSchema = z.object({ content: z.string().max(24000).refine(value => !!value.trim()) });

function clientIp(headers: Headers) {
  // 入口代理应覆盖真实 IP 头；缺失或无效的地址共用一个限额。
  const ip = headers.get('x-real-ip') || headers.get('cf-connecting-ip')
    || headers.get('x-forwarded-for')?.split(',').at(-1)?.trim();
  return ip && isIP(ip) ? ip : 'unknown';
}

/** 同时限制分块传输和声明了 Content-Length 的请求。 */
async function readBody(request: NextRequest): Promise<unknown> {
  if (Number(request.headers.get('content-length')) > MAX_BYTES) throw new RangeError();
  const reader = request.body?.getReader();
  if (!reader) return null;
  const decoder = new TextDecoder();
  let size = 0;
  let json = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BYTES) {
      void reader.cancel().catch(() => {});
      throw new RangeError();
    }
    json += decoder.decode(value, { stream: true });
  }
  return JSON.parse(json + decoder.decode());
}

export async function handleEditorRequest(request: NextRequest, scenario: EditorScenario) {
  const started = Date.now();
  const auth = await requirePermission(request, CONTENT_EDIT);
  const userId = 'user' in auth ? auth.user.id : null;
  let estimatedInputTokens = 0;
  let outputBytes = 0;
  let usage: { input: number; output: number } | undefined;
  function audit(outcome: string) {
    console.info('ai.editor', {
      userId, scenario, outcome, durationMs: Date.now() - started,
      tokens: usage ?? { input: estimatedInputTokens, output: Math.ceil(outputBytes / 3) },
      estimated: !usage,
    });
  }
  function reject(status: number, message: string, reason: string) {
    audit(reason);
    return NextResponse.json({ status: false, message }, { status, headers: { 'Cache-Control': 'no-store' } });
  }
  if ('error' in auth) return reject(auth.status, auth.error, 'permission');

  const origin = request.headers.get('origin');
  const allowedOrigin = process.env.NODE_ENV === 'production' ? new URL(getSiteUrl()).origin : request.nextUrl.origin;
  if ((origin !== null && origin !== allowedOrigin) || request.headers.get('sec-fetch-site') === 'cross-site') {
    return reject(403, '仅允许本站调用', 'origin');
  }

  let body: unknown;
  try {
    body = await readBody(request);
  } catch (error) {
    return error instanceof RangeError
      ? reject(413, '请求体过大', 'size')
      : reject(400, '请求格式错误', 'json');
  }
  const parsed = (scenario === 'ai_text' ? textSchema : descriptionSchema).safeParse(body);
  if (!parsed.success) {
    return reject(400, scenario === 'ai_text'
      ? '请选择有效操作，正文需 5 至 5000 字符，上下文最多 5000 字符'
      : '请提供 1 至 24000 字符的文章正文', 'validation');
  }
  const data = parsed.data;
  const input = 'content' in data ? data.content : data.text + (data.context ?? '');
  estimatedInputTokens = Math.ceil(Buffer.byteLength(input) / 3);
  if (estimatedInputTokens > 16000) return reject(413, '输入过长，请缩短正文', 'tokens');

  const quota = await acquireEditorQuota(auth.user.id, clientIp(request.headers), scenario).catch(() => null);
  if (!quota || quota.denied === 'circuit') {
    return reject(503, 'AI 服务暂不可用，请稍后重试', quota?.denied ?? 'quota_unavailable');
  }
  if (quota.denied) return reject(429, '调用过于频繁或额度已用尽，请稍后重试', quota.denied);

  // 从首块之前到最后一块都受同一截止时间约束。客户端取消不计入上游故障。
  const { release } = quota;
  const controller = new AbortController();
  const signal = controller.signal;
  const timer = setTimeout(() => controller.abort('timeout'), EDITOR_TIMEOUT_MS);
  const cancel = () => controller.abort('cancelled');
  request.signal.addEventListener('abort', cancel, { once: true });
  if (request.signal.aborted) cancel();
  function finish(outcome: string) {
    clearTimeout(timer);
    request.signal.removeEventListener('abort', cancel);
    void release(outcome === 'timeout' || outcome === 'upstream')
      .catch(() => console.warn('ai.editor 释放额度失败', { userId, scenario }));
  }
  const options = {
    signal,
    onUsage(input: number, output: number) { usage = { input, output }; },
  };
  let stream: ReadableStream<Uint8Array>;
  try {
    signal.throwIfAborted();
    stream = await Promise.race([
      'content' in data ? generDescriptionStream(data.content, options) : processAITextStream(data, options),
      new Promise<never>((_, fail) => signal.addEventListener('abort', () => fail(signal.reason), { once: true })),
    ]);
  } catch {
    const reason = signal.reason ?? 'upstream';
    finish(reason);
    return reject(reason === 'timeout' ? 504 : reason === 'cancelled' ? 499 : 502,
      reason === 'timeout' ? '生成超时，请稍后重试' : '生成中断，请稍后重试', reason);
  }

  const reader = stream.getReader();
  const response = new ReadableStream<Uint8Array>({
    start(target) {
      signal.addEventListener('abort', () => {
        void reader.cancel().catch(() => {});
        target.error(new Error('生成中断'));
        finish(signal.reason);
        audit(signal.reason);
      }, { once: true });
    },
    async pull(target) {
      try {
        const { done, value } = await reader.read();
        if (signal.aborted) return;
        if (done) {
          target.close();
          finish('success');
          audit('success');
          return;
        }
        outputBytes += value.byteLength;
        target.enqueue(value);
      } catch {
        if (!signal.aborted) controller.abort('upstream');
      }
    },
    cancel,
  });
  return createStreamResponse(response, { additionalHeaders: { 'Cache-Control': 'private, no-store' } });
}
