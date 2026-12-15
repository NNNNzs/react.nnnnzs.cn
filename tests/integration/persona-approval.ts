import { execFile } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { PERSONA_APPROVAL_MANAGE } from '@/constants/permissions';
import type { AuthUser } from '@/types/auth';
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
  const caller: AuthUser = { id: 7, account: 'fixture', nickname: 'fixture', avatar: null, roles: ['fixture'],
    permissions: [PERSONA_APPROVAL_MANAGE], dataScopes: { [PERSONA_APPROVAL_MANAGE]: 'all' } };
  const call = (tool: string, input: Record<string, unknown>) => executeApprovalTool(tool, { id, ...input }, caller);
  const statusList = () => executeApprovalTool('persona_batch_list', { limit: 100 }, caller);
  await assert.rejects(executeApprovalTool('persona_batch_status', { id }, { ...caller, permissions: [] }),
    { status: 403 });
  const payload = {
    title: '测试批次', ready: true,
    candidates: [{ id: candidateId, version: 1, summary: '仅为测试摘要', suggestedLevel: 'summary', risk: '已脱敏',
      score: 80, sourceRef: 'opaque_fixture', sourceType: 'fixture', sourceDate: '2026-12-15', generatedBy: 'fixture' }],
  };
  t.after(() => prisma.$disconnect());
  await Promise.all([call('persona_batch_upsert', payload), call('persona_batch_upsert', payload)]);
  assert.equal(await prisma.tbPersonaApprovalBatch.count({ where: { id } }), 1);
  const start = await getApprovalBatch(1, id);
  assert.ok(!JSON.stringify(await statusList()).includes(id));
  await assert.rejects(executeApprovalTool('persona_batch_list', { status: 'ready' }, caller), { status: 400 });
  await assert.rejects(call('persona_batch_decisions', {}), /只可读取/);
  const competing = await Promise.allSettled(['公开示例甲', '公开示例乙'].map(publicSummary =>
    updateApprovalBatch(1, id, { action: 'decide', decision: 'edit_approve', level: 'summary', publicSummary,
      candidateId, revision: start.revision })));
  assert.deepEqual(competing.map(x => x.status).sort(), ['fulfilled', 'rejected']);
  const draft = await getApprovalBatch(1, id);
  const submitted = await updateApprovalBatch(1, id, { action: 'submit', revision: draft.revision });
  assert.equal(submitted.status, 'submitted');
  assert.ok(JSON.stringify(await statusList()).includes(id));
  const projection = JSON.stringify(await call('persona_batch_decisions', {}));
  assert.ok(!projection.includes('仅为测试摘要') && !projection.includes('risk'));
  assert.ok(projection.includes('opaque_fixture'));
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
  assert.ok(!JSON.stringify(await statusList()).includes(id));
  assert.equal(await prisma.tbPersonaApprovalAudit.count({ where: { batch_id: id, actor: 'mcp:7',
    action: 'persona_batch_result:result' } }), 2);
  assert.equal(completed.items[0]?.publicVersion, 'fixture_revision_1');
  assert.equal(await prisma.tbPersonaApprovalAudit.count({ where: { batch_id: id, action: 'decide' } }), 1);
  assert.equal(await prisma.tbPersonaApprovalIdentity.count({ where: { batch_id: id } }), 1);
});


test('统一 RBAC seed 补齐审批工具、清理两条旧接口并保留已有配置', async t => {
  const url = new URL(process.env.DATABASE_URL ?? '');
  assert.equal(url.protocol, 'mysql:');
  assert.equal(url.hostname, '127.0.0.1');
  assert.equal(url.pathname, '/blog_test', '只允许隔离的本机临时库');
  t.after(() => prisma.$disconnect());

  const legacy = [
    { code: 'persona_status', api_method: 'GET' },
    { code: 'persona_action', api_method: 'POST' },
  ];
  // 独立 fixture 与旧接口使用相同模块，不应被按模块误删。
  const unrelated = 'persona_other_' + randomUUID().slice(0, 8);
  const getRegistry = (code: string) => prisma.tbApiRegistry.findUniqueOrThrow({ where: { code } });
  for (const row of legacy) {
    await prisma.tbApiRegistry.create({
      data: { ...row, api_path: '/api/admin/persona', name: row.code, module: 'persona',
        permission_code: 'persona:manage', mcp_enabled: 0, status: 1 },
    });
  }
  await prisma.tbApiRegistry.create({
    data: { code: unrelated, api_path: '/fixture/' + unrelated, api_method: 'GET', name: unrelated,
      module: 'persona', permission_code: 'persona:manage', auto_discovered: 0 },
  });
  const before = await prisma.tbPersonaApprovalBatch.count();
  // 模拟站长只在 .env 配置 DATABASE_URL，而未在 shell 导出变量。
  const envDir = await mkdtemp(join(tmpdir(), 'persona-rbac-seed-'));
  t.after(() => rm(envDir, { recursive: true, force: true }));
  const dotenvPath = join(envDir, '.env');
  await writeFile(dotenvPath, `DATABASE_URL=${JSON.stringify(url.href)}\n`, { mode: 0o600 });
  const env: NodeJS.ProcessEnv = { ...process.env, DOTENV_CONFIG_PATH: dotenvPath };
  delete env.DATABASE_URL;
  const runSeed = () => promisify(execFile)('pnpm', ['exec', 'tsx', 'prisma/seed-rbac.ts'], { env });

  await runSeed();
  const codes = ['persona_batch_upsert', 'persona_batch_status', 'persona_batch_list',
    'persona_batch_decisions', 'persona_batch_result'];
  const installed = await Promise.all(codes.map(getRegistry));
  assert.equal((await prisma.tbPermission.findUniqueOrThrow({
    where: { code: PERSONA_APPROVAL_MANAGE },
  })).name, '数字人审批');
  for (const row of installed) {
    assert.equal(row.mcp_tool_name, row.code);
    assert.equal(row.permission_code, PERSONA_APPROVAL_MANAGE);
    assert.equal(row.mcp_enabled, 0);
    assert.equal(row.status, 1);
    assert.ok(row.input_schema);
  }
  const obsoleteCodes = legacy.map(row => row.code);
  assert.equal(await prisma.tbApiRegistry.count({ where: { code: { in: obsoleteCodes } } }), 0);
  assert.equal((await getRegistry(unrelated)).module, 'persona');

  const code = 'persona_batch_status';
  const config = { mcp_tool_name: 'fixture_custom_status', status: 0, mcp_enabled: 1 };
  await prisma.tbApiRegistry.update({ where: { code }, data: config });
  await runSeed();
  const saved = await getRegistry(code);
  assert.deepEqual({
    mcp_tool_name: saved.mcp_tool_name, status: saved.status, mcp_enabled: saved.mcp_enabled,
  }, config);
  assert.equal(saved.permission_code, PERSONA_APPROVAL_MANAGE);
  assert.equal(await prisma.tbApiRegistry.count({ where: { code: { in: codes } } }), 5);
  assert.equal(await prisma.tbApiRegistry.count({ where: { code: { in: obsoleteCodes } } }), 0);
  assert.equal(await prisma.tbPersonaApprovalBatch.count(), before);
});
