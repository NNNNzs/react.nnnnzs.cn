import { randomUUID } from 'node:crypto';
import redis from '@/lib/redis';

export const EDITOR_TIMEOUT_MS = 60_000;
export type EditorScenario = 'ai_text' | 'description';

// 两个接口共用用户、IP 和并发额度。原子检查后再计费，拒绝请求不占用额度。
// 并发租约独立过期，避免进程退出或旧请求释放新请求的名额。
const ACQUIRE = `
local limits = {10, 30, 100}
local windows = {60, 60, 86400}
if tonumber(redis.call('GET', KEYS[6]) or '0') >= 5 then return 'circuit' end
for i = 1, 3 do
  if tonumber(redis.call('GET', KEYS[i]) or '0') >= limits[i] then
    return ({'user', 'ip', 'daily'})[i]
  end
end
local now = tonumber(redis.call('TIME')[1])
for i = 4, 5 do
  redis.call('ZREMRANGEBYSCORE', KEYS[i], '-inf', now)
  if redis.call('ZCARD', KEYS[i]) >= (i == 4 and 2 or 8) then return 'concurrency' end
end
for i = 1, 3 do
  if redis.call('INCR', KEYS[i]) == 1 then redis.call('EXPIRE', KEYS[i], windows[i]) end
end
for i = 4, 5 do
  redis.call('ZADD', KEYS[i], now + tonumber(ARGV[2]), ARGV[1])
  redis.call('EXPIRE', KEYS[i], ARGV[2])
end
return 'ok'
`;

const RELEASE = `
for i = 1, 2 do redis.call('ZREM', KEYS[i], ARGV[1]) end
if ARGV[2] == 'failure' and redis.call('INCR', KEYS[3]) == 1 then
  redis.call('EXPIRE', KEYS[3], 60)
end
return 1
`;

export async function acquireEditorQuota(userId: number, ip: string, scenario: EditorScenario) {
  const prefix = 'ai:{editor}:';
  const lease = randomUUID();
  const keys = [
    prefix + 'user:' + userId, prefix + 'ip:' + ip, prefix + 'day:' + userId,
    prefix + 'active:' + userId, prefix + 'active', prefix + 'failures:' + scenario,
  ];
  const result = await redis.eval(ACQUIRE, keys, [lease, String(EDITOR_TIMEOUT_MS / 1000 + 5)]);
  if (result !== 'ok') {
    if (result === 'circuit' || result === 'user' || result === 'ip' || result === 'daily' || result === 'concurrency') {
      return { denied: result } as const;
    }
    throw new Error('AI 额度检查异常');
  }
  return {
    release: (failed: boolean) => redis.eval(RELEASE, keys.slice(3), [lease, failed ? 'failure' : 'done']),
  };
}
