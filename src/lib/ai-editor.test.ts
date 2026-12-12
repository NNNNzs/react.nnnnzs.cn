import assert from 'node:assert/strict';
import test, { beforeEach, type TestContext } from 'node:test';
import { ChatOpenAI } from '@langchain/openai';
import { NextRequest } from 'next/server';
import redis from './redis';
import { EDITOR_TIMEOUT_MS } from './ai-editor-quota';

globalThis.prisma = {
  tbPostIndexJob: {},
  contentTopic: {}, contentDraft: {}, contentDraftSlide: {}, contentAsset: {},
  tbPost: { fields: { slug: true } }, tbAiTemplateVersion: {},
  tbUserRole: { findMany: ({ where }: { where: { user_id: number } }) => where.user_id === 7 ? [{ role_id: 1 }] : [] },
  tbRolePermission: { findMany: () => [{ permission: { code: 'content:edit' }, data_scope: 'self' }] },
  tbAiTemplate: { findFirst: () => ({
    slug: 'blog-post-description', scope: 'content', status: 'ACTIVE', current_version: 1,
    versions: [{ version: 1, status: 'ACTIVE', content: '概括文章' }],
  }) },
  tbAiScenarioBinding: { findFirst: () => ({
    model: 'gpt-test', max_tokens: 9000, temperature: 0,
    provider: { base_url: 'https://example.invalid', api_key: 'test' },
  }) },
} as unknown as typeof globalThis.prisma;
const { POST: processText } = await import('@/app/api/ai/process/route');
const { POST: describe } = await import('@/app/api/ai/generate/description/route');

const site = 'https://www.nnnnzs.cn';
const input = { text: '私密测试文本', action: 'refine' };
function request(body: unknown, token = 'editor', origin = site) {
  return new NextRequest(site + '/api/ai/test', {
    method: 'POST',
    headers: { origin, 'x-real-ip': '192.0.2.1', ...(token ? { authorization: 'Bearer ' + token } : {}) },
    body: JSON.stringify(body),
  });
}
const calls = [
  { handler: processText, body: input, limit: 2048 },
  { handler: describe, body: { content: input.text }, limit: 512 },
];
beforeEach(t => {
  if (!('mock' in t)) throw new Error('需要测试上下文');
  t.mock.method(redis, 'get', async (key: string) => JSON.stringify({ id: key === 'user:editor' ? 7 : 8, roles: [] }));
  t.mock.method(redis, 'expire', async () => 1);
});
function mockQuota(t: TestContext, result = 'ok') {
  return t.mock.method(redis, 'eval', async (_: string, keys: string[], args: string[]) => {
    assert.ok(args[0]);
    if (keys.length === 3) return 1;
    assert.equal(keys[0], 'ai:{editor}:user:7');
    assert.equal(keys[1], 'ai:{editor}:ip:192.0.2.1');
    return result;
  });
}

test('两个接口先鉴权和校验来源，再检查输入，拒绝请求不消耗额度', async t => {
  const quota = mockQuota(t);
  for (const { handler, body } of calls) {
    assert.equal((await handler(request({}, ''))).status, 401);
    assert.equal((await handler(request(body, 'reader'))).status, 403);
    assert.equal((await handler(request(body, 'editor', 'https://other.invalid'))).status, 403);
    assert.equal((await handler(request({}))).status, 400);
    assert.equal((await handler(request('x'.repeat(100000)))).status, 413);
  }
  assert.equal((await processText(request({ ...input, context: 'x'.repeat(5001) }))).status, 400);
  assert.equal((await describe(request({ content: '字'.repeat(16001) }))).status, 413);
  assert.equal(quota.mock.callCount(), 0);
});

test('用户、IP、并发和日额度超限返回 429，熔断及额度服务故障返回 503', async t => {
  for (const reason of ['user', 'ip', 'concurrency', 'daily', 'circuit', 'unknown']) {
    const quota = mockQuota(t, reason);
    for (const { handler, body } of calls) {
      const response = await handler(request(body));
      assert.equal(response.status, ['circuit', 'unknown'].includes(reason) ? 503 : 429);
      assert.equal(response.headers.has('Access-Control-Allow-Origin'), false);
    }
    quota.mock.restore();
  }
});

test('流式输出遵守场景上限，完成后释放租约，审计真实用量且不包含正文', async t => {
  const quota = mockQuota(t);
  const logs = t.mock.method(console, 'info', () => {});
  const limits: number[] = [];
  // 只替换 HTTP 传输，校验 LangChain 实际发出的参数和 SSE 用量解析。
  t.mock.method(globalThis, 'fetch', async (_: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body));
    limits.push(body.max_tokens ?? body.max_completion_tokens);
    const events = [
      { choices: [{ index: 0, delta: { role: 'assistant', content: '生成结果' }, finish_reason: null }] },
      { choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] },
      { choices: [], usage: { prompt_tokens: 12, completion_tokens: 4, total_tokens: 16 } },
    ];
    return new Response(events.map(chunk => 'data: ' + JSON.stringify(chunk) + '\n\n').join('') + 'data: [DONE]\n\n', {
      headers: { 'Content-Type': 'text/event-stream' },
    });
  });
  for (const { handler, body, limit } of calls) {
    const response = await handler(request(body));
    assert.equal(response.status, 200);
    assert.equal(response.headers.has('Access-Control-Allow-Origin'), false);
    assert.equal(await response.text(), '生成结果');
    assert.equal(limits.at(-1), limit);
    const event = logs.mock.calls.at(-1)?.arguments[1];
    assert.equal(event.outcome, 'success');
    assert.deepEqual(event.tokens, { input: 12, output: 4 });
    assert.equal(JSON.stringify(event).includes(input.text), false);
  }
  assert.equal(quota.mock.callCount(), 4);
});

test('首块前超时返回 504，取消响应不会触发熔断', async t => {
  const quota = mockQuota(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const stalled = t.mock.method(ChatOpenAI.prototype, 'stream', async () => {
    t.mock.timers.tick(EDITOR_TIMEOUT_MS);
    return new Promise<never>(() => {});
  });
  assert.equal((await processText(request(input))).status, 504);
  assert.equal(quota.mock.calls[1].arguments[2][1], 'failure');
  stalled.mock.restore();
  t.mock.method(ChatOpenAI.prototype, 'stream', async () => new ReadableStream());
  const response = await processText(request(input));
  await response.body!.cancel();
  assert.equal(quota.mock.calls[3].arguments[2][1], 'done');
  const timeout = await processText(request(input));
  t.mock.timers.tick(EDITOR_TIMEOUT_MS);
  await assert.rejects(timeout.text(), /生成中断/);
  assert.equal(quota.mock.calls[5].arguments[2][1], 'failure');
});
