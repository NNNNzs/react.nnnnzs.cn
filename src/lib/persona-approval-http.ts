import { NextResponse } from 'next/server';
import { getRedisClient } from '@/lib/redis';
import { ApprovalError } from '@/services/persona-approval';

export const NO_STORE = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' };

export function permitApprovalOrigin(request: Request): boolean {
  const origin = request.headers.get('origin');
  if (!origin || request.headers.get('sec-fetch-site') === 'cross-site') return false;
  if (origin === new URL(request.url).origin) return true;
  try { return origin === new URL(process.env.NEXT_PUBLIC_SITE_URL ?? '').origin; }
  catch { return false; }
}

export async function approvalRateLimit(actor: string, max: number) {
  const key = `personality-approval:rate:${actor}`;
  const count = await getRedisClient().eval(
    "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],60) end; return n",
    1, key,
  );
  return Number(count) <= max;
}

export class BodyError extends Error {
  constructor(readonly status: number) { super('Invalid request body'); }
}

export async function readApprovalJson(request: Request, maxBytes: number): Promise<unknown> {
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') ?? '')) throw new BodyError(415);
  const size = Number(request.headers.get('content-length') ?? 0);
  if (size > maxBytes) throw new BodyError(413);
  const reader = request.body?.getReader();
  if (!reader) throw new BodyError(400);
  const decoder = new TextDecoder('utf-8', { fatal: true });
  let bytes = 0, value = '';
  try {
    for (;;) {
      const chunk = await reader.read();
      if (chunk.done) break;
      bytes += chunk.value.byteLength;
      if (bytes > maxBytes) { await reader.cancel().catch(() => {}); throw new BodyError(413); }
      value += decoder.decode(chunk.value, { stream: true });
    }
    return JSON.parse(value + decoder.decode()) as unknown;
  } catch (error) {
    if (error instanceof BodyError) throw error;
    throw new BodyError(400);
  } finally {
    reader.releaseLock();
  }
}

export function approvalOk(data: unknown) {
  return NextResponse.json({ status: true, data }, { headers: NO_STORE });
}
export function approvalReject(status: number, message: string, code?: string) {
  return NextResponse.json({ status: false, message, ...(code ? { code } : {}) }, {
    status, headers: { ...NO_STORE, ...(status === 429 ? { 'Retry-After': '60' } : {}) },
  });
}
export function approvalFailure(error: unknown) {
  if (error instanceof ApprovalError) return approvalReject(error.status, error.message, error.code);
  if (error instanceof BodyError) return approvalReject(error.status, '请求格式不正确或超出大小限制');
  console.error('[persona-approval] request failed');
  return approvalReject(503, '审批服务暂不可用，请稍后重试');
}
