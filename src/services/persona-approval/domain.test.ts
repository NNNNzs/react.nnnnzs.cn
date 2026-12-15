import test from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { ApprovalError, approvalToolSchemas, decide, ingest, parse, patchSchema, report } from './domain';

const time = '2026-12-01T00:00:00.000Z';
const candidate = {
  id: 'a', version: 1, summary: '熟悉工具开发', risk: '只作概括', score: 100,
  sourceType: 'session', sourceRef: 'opaque_012345', sourceDate: '2026-11-01',
  suggestedLevel: 'generalized' as const, generatedBy: 'hermes-1',
};
const input = { id: 'day-1', title: '周一', ready: true, candidates: [candidate] };
const create = (ready = true) => ingest(null, { ...input, ready }, time);
const operationId = randomUUID();
const claim = { id: input.id, operationId, action: 'claim' as const };
const finish = { ...claim, action: 'finish' as const };
const approve = {
  action: 'decide' as const, revision: 1, candidateId: 'a',
  decision: 'approve' as const, level: 'generalized' as const,
};
const publish = {
  ...claim, action: 'result' as const, candidateId: 'a', result: 'published' as const, publicVersion: 'v1',
};
function submitted() {
  const saved = decide(create(), approve, 9, time);
  return decide(saved, { action: 'submit', revision: 2 }, 9, time);
}

test('不保留凭据、内部地址、原话或扩展字段，失败响应不回显输入', () => {
  for (const extra of [
    { raw: 'message' }, { summary: 'https://private.example' }, { summary: '用户：原话' },
    { sourceRef: 'http://127.0.0.1' }, { summary: '运行于 192.168.1.4' },
    { risk: 'Bearer abcdefg' }, { summary: 'api_key=secret' }, { sourceRef: 'sk-secret123456' },
    { generatedBy: 'hermes/secret' }, { sourceDate: '2025-02-29' }, { summary: 'a@example.org' },
    { summary: 'a'.repeat(361) }, { score: 120 }, { summary: '连接 intranet.local' },
  ]) {
    assert.throws(() => parse(approvalToolSchemas.persona_batch_upsert, {
      ...input, candidates: [{ ...candidate, ...extra }],
    }), { status: 400, message: '请检查审批参数和脱敏内容' });
  }
  assert.throws(() => parse(patchSchema, { ...approve, publicSummary: '10.1.2.3' }), ApprovalError);
  assert.throws(() => parse(approvalToolSchemas.persona_batch_result, { ...publish, raw: 'hidden' }), ApprovalError);
});

test('收集时仅能追加或升级；高分不自动批准；重放不会覆盖决定', () => {
  const draft = create(false);
  const item = { ...candidate, version: 2 };
  const updated = ingest(draft, { ...input, candidates: [item] }, time);
  assert.equal(updated.status, 'ready');
  assert.equal(updated.items[0].decision, null);
  assert.throws(() => report(updated, claim, time), ApprovalError);
  assert.throws(() => decide(updated, { action: 'submit', revision: 2 }, 9, time), ApprovalError);
  const saved = decide(updated, { ...approve, revision: 2 }, 9, time);
  assert.equal(ingest(saved, { ...input, candidates: [item] }, time), saved);
  assert.throws(() => ingest(saved, input, time), ApprovalError);
  assert.throws(() => ingest(saved, { ...input, candidates: [{ ...item, score: 0 }] }, time), ApprovalError);
  assert.throws(() => report(saved, claim, time), ApprovalError);
  assert.throws(() => decide(saved, approve, 9, time), ApprovalError);
  assert.throws(() => decide(create(), { ...approve, level: 'none' }, 9, time), ApprovalError);
  assert.throws(() => decide(create(), { ...approve, decision: 'reject' }, 9, time), ApprovalError);
});

test('撤回与认领互斥；同一结果可重试，不可覆盖或二次认领', () => {
  const batch = submitted();
  assert.equal(ingest(batch, input, time), batch);
  assert.throws(() => decide(batch, { ...approve, revision: 3 }, 9, time), ApprovalError);
  const withdrawn = decide(batch, { action: 'withdraw', revision: 3 }, 9, time);
  assert.throws(() => report(withdrawn, claim, time), ApprovalError);
  const started = report(batch, claim, time);
  assert.equal(report(started, claim, time), started);
  assert.throws(() => report(started, { ...claim, operationId: randomUUID() }, time), ApprovalError);
  assert.throws(() => decide(started, { action: 'withdraw', revision: 4 }, 9, time), ApprovalError);
  assert.throws(() => report(started, finish, time), ApprovalError);
  const written = report(started, publish, time);
  const completed = report(written, finish, time);
  assert.equal(completed.status, 'completed');
  assert.equal(report(completed, publish, time), completed);
  assert.equal(report(completed, finish, time), completed);
  assert.throws(() => report(completed, { ...publish, publicVersion: 'v2' }, time), ApprovalError);
});

test('拒绝与暂缓决不交付；修改后仅使用拟公开文本；过期可以跳过', () => {
  for (const decision of ['reject', 'defer'] as const) {
    const batch = decide(create(), { ...approve, decision, level: 'none' }, 9, time);
    const started = report(decide(batch, { action: 'submit', revision: 2 }, 9, time), claim, time);
    assert.equal(started.items[0].publicSummary, null);
    assert.equal(started.items[0].result, 'skipped');
    assert.throws(() => report(started, publish, time), ApprovalError);
    assert.equal(report(started, finish, time).status, 'completed');
  }
  const changed = decide(create(), { ...approve, decision: 'edit_approve', publicSummary: '新摘要' }, 9, time);
  assert.equal(changed.items[0].publicSummary, '新摘要');
  const started = report(submitted(), claim, time);
  const skipped = report(started, { ...claim, action: 'result', candidateId: 'a',
    result: 'skipped', failureCode: 'expired' }, time);
  assert.throws(() => report(skipped, publish, time), ApprovalError);
  assert.equal(report(skipped, finish, time).status, 'completed');
});

test('部分失败保留已发布版本，重试仅能变更未完成结果', () => {
  const batch = ingest(null, { ...input, candidates: [candidate, { ...candidate, id: 'b' }] }, time);
  const edited = decide(decide(batch, approve, 9, time), { ...approve, revision: 2, candidateId: 'b' }, 9, time);
  const started = report(decide(edited, { action: 'submit', revision: 3 }, 9, time), claim, time);
  const published = report(started, publish, time);
  const partial = report(published, { ...claim, action: 'result', candidateId: 'b', result: 'failed', failureCode: 'publish_failed' }, time);
  const failed = report(partial, finish, time);
  assert.equal(failed.status, 'failed');
  const retry = report(failed, claim, time);
  assert.throws(() => report(retry, { ...publish, publicVersion: 'v2' }, time), ApprovalError);
  assert.equal(report(report(retry, { ...publish, candidateId: 'b' }, time), finish, time).status, 'completed');
});
