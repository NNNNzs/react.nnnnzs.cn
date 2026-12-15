import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { prisma } from '@/lib/prisma';
import { executeApprovalTool, getApprovalBatch, updateApprovalBatch } from '@/services/persona-approval';

test('审批批次的并发写入、撤回、幂等发布回执和审计（隔离 MySQL）', async t => {
  const url = new URL(process.env.DATABASE_URL ?? '');
  assert.equal(url.protocol, 'mysql:');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/blog_test', '只允许隔离的本机临时库');
  const id = randomUUID();
  const candidateId = randomUUID();
  const operationId = randomUUID();
  const call = (tool: string, input: Record<string, unknown>) => executeApprovalTool(tool, { id, ...input });
  const payload = {
    title: '测试批次', ready: true,
    candidates: [{ id: candidateId, version: 1, summary: '仅为测试摘要', suggestedLevel: 'summary', risk: '已脱敏',
      score: 80, sourceRef: 'opaque_fixture', sourceType: 'fixture', sourceDate: '2026-12-15', generatedBy: 'fixture' }],
  };
  t.after(() => prisma.$disconnect());
  await Promise.all([call('persona_batch_upsert', payload), call('persona_batch_upsert', payload)]);
  assert.equal(await prisma.tbPersonaApprovalBatch.count({ where: { id } }), 1);
  const start = await getApprovalBatch(1, id);
  await assert.rejects(call('persona_batch_decisions', {}), /只可读取/);
  const competing = await Promise.allSettled(['公开示例甲', '公开示例乙'].map(publicSummary =>
    updateApprovalBatch(1, id, { action: 'decide', decision: 'edit_approve', level: 'summary', publicSummary,
      candidateId, revision: start.revision })));
  assert.deepEqual(competing.map(x => x.status).sort(), ['fulfilled', 'rejected']);
  const draft = await getApprovalBatch(1, id);
  const submitted = await updateApprovalBatch(1, id, { action: 'submit', revision: draft.revision });
  assert.equal(submitted.status, 'submitted');
  await call('persona_batch_upsert', payload);
  assert.equal((await getApprovalBatch(1, id)).revision, submitted.revision);
  await assert.rejects(updateApprovalBatch(1, id, { action: 'decide', decision: 'reject', level: 'none',
    candidateId, revision: submitted.revision }));
  await call('persona_batch_result', { action: 'claim', operationId });
  await assert.rejects(call('persona_batch_result', { action: 'claim', operationId: randomUUID() }));
  const publish = { action: 'result', operationId, candidateId, result: 'published', publicVersion: 'fixture_revision_1' };
  await call('persona_batch_result', publish);
  const published = await getApprovalBatch(1, id);
  await call('persona_batch_result', publish);
  assert.equal((await getApprovalBatch(1, id)).revision, published.revision);
  await call('persona_batch_result', { action: 'finish', operationId });
  const completed = await getApprovalBatch(1, id);
  assert.equal(completed.status, 'completed');
  assert.equal(completed.items[0]?.publicVersion, 'fixture_revision_1');
  assert.equal(await prisma.tbPersonaApprovalAudit.count({ where: { batch_id: id, action: 'decide' } }), 1);
  assert.equal(await prisma.tbPersonaApprovalIdentity.count({ where: { batch_id: id } }), 1);
});
