import assert from 'node:assert/strict';
import test from 'node:test';
import { tool } from '@langchain/core/tools';
import { z } from 'zod';
import { assembleAgentTools } from './tool-assembly';
import { agentToolPolicy } from './tool-policy';
import { executeWithPolicy } from './tool-execution';

const read = agentToolPolicy('chat', 'search_posts');
const transient = Object.assign(new Error('连接中断'), { code: 'ECONNRESET' });

test('LangChain 工具保留调用 ID，读取瞬断时最多重试一次', async () => {
  let attempts = 0;
  const source = tool(async ({ query }, config) => {
    assert.ok(config?.signal);
    if (!attempts++) throw transient;
    return query;
  }, { name: 'search_posts', description: '测试', schema: z.object({ query: z.string() }) });
  const [wrapped] = assembleAgentTools('chat', [source]);
  const response = await wrapped.invoke({ type: 'tool_call', id: 't1', name: source.name, args: { query: '测试' } });
  assert.equal(response.tool_call_id, 't1');
  assert.equal(response.content, '测试');
  assert.equal(attempts, 2);
  assert.equal(wrapped.schema, source.schema);
});

test('禁止重试外部请求、提案和权限错误，持续瞬断只执行两次', async () => {
  for (const [policy, error, expected] of [
    [agentToolPolicy('chat', 'web_search'), transient, 1],
    [agentToolPolicy('create', 'emit_draft_patch'), transient, 1],
    [read, new Error('无权限'), 1],
    [read, transient, 2],
  ] as const) {
    let calls = 0;
    await assert.rejects(executeWithPolicy(policy, undefined, async () => {
      calls++;
      throw error;
    }), error);
    assert.equal(calls, expected);
  }
});

test('超时终止等待并通知下游，调用前和执行中取消均阻止重试', async () => {
  let calls = 0;
  let aborted = 0;
  const stall = (signal: AbortSignal) => new Promise<never>(() => {
    calls++;
    signal.addEventListener('abort', () => { aborted++; });
  });
  await assert.rejects(executeWithPolicy({ ...read, timeoutMs: 10 }, undefined, stall), { name: 'TimeoutError' });
  const controller = new AbortController();
  const running = executeWithPolicy(read, controller.signal, stall);
  controller.abort();
  await assert.rejects(running, { name: 'AbortError' });
  await assert.rejects(executeWithPolicy(read, controller.signal, stall), { name: 'AbortError' });
  assert.equal(calls, 2);
  assert.equal(aborted, 2);
});
