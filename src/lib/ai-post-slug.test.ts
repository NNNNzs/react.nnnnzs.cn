import assert from 'node:assert/strict';
import test from 'node:test';
import { createPostSlugGenerator } from './ai-post-slug';

test('文章 slug 生成使用标题和英文提示词，拒绝无效结果', async (t) => {
  let answer = 'Nextjs-Cache';
  let calls = 0;
  t.mock.method(globalThis, 'fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
    calls++;
    assert.equal(String(input), 'https://example.test/v1/chat/completions');
    const body = JSON.parse(String(init?.body));
    assert.equal(body.model, 'test-model');
    assert.equal(body.messages[0].role, 'system');
    assert.match(body.messages[0].content, /natural English keywords/);
    assert.equal(body.messages[1].role, 'user');
    assert.deepEqual(JSON.parse(body.messages[1].content), { title: 'Next.js 缓存实践' });

    return Response.json({
      id: 'test',
      object: 'chat.completion',
      model: 'test-model',
      choices: [{ index: 0, message: { role: 'assistant', content: answer }, finish_reason: 'stop' }],
    });
  });

  const generate = createPostSlugGenerator({
    base_url: 'https://example.test/v1', model: 'test-model', api_key: 'test-key',
  });
  assert.equal(await generate('Next.js 缓存实践'), 'nextjs-cache');
  answer = 'https://example.test/post/nextjs-cache';
  await assert.rejects(() => generate('Next.js 缓存实践'), /链接名称不符合格式/);
  answer = '2026-11-27';
  await assert.rejects(() => generate('Next.js 缓存实践'), /链接名称不符合格式/);
  assert.equal(calls, 3);
});
