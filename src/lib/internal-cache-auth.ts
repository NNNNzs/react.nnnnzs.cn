import { timingSafeEqual } from 'node:crypto';

export function isAuthorizedInternalCacheRequest(request: Request): boolean {
  const host = request.headers.get('host')?.toLowerCase() ?? '';
  if (!/^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?$/.test(host)) return false;
  const secret = process.env.CDN_PURGE_SECRET;
  const token = request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!secret || !token) return false;
  const expected = Buffer.from(secret);
  const actual = Buffer.from(token);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
