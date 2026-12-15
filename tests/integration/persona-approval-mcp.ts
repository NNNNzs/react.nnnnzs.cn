/** 仅针对隔离的本机 Next + MariaDB/MySQL + Redis 运行。 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { PERSONA_APPROVAL_MANAGE, POST_VIEW, USER_MANAGE, USER_VIEW } from '@/constants/permissions';
import { generateToken, storeToken, TOKEN_KEY } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { closeRedis } from '@/lib/redis';
import { createLongTermToken } from '@/services/token';
import { personaApprovalEntries } from '@/services/mcp/persona-approval-entries';
import { syncMcpOnlyEntries } from '../../scripts/db/sync-mcp-only';
import { getUserById } from '@/services/user';

test('现有博客 LTK 按分配权限发现/执行，发布回执丢包安全复用', { timeout: 150_000 }, async t => {
  const base = new URL(process.env.PERSONA_TEST_ORIGIN ?? '');
  const db = new URL(process.env.DATABASE_URL ?? '');
  assert.equal(base.hostname, '127.0.0.1');
  assert.equal(db.hostname, '127.0.0.1');
  assert.equal(db.pathname, '/blog_test');

  // 保留常规 MCP 工具，核对审批显隐不会影响现有工具列表。
  await prisma.tbApiRegistry.upsert({
    where: { code: 'post_list' },
    create: { code: 'post_list', name: '文章列表', module: 'post', api_path: '/api/post/list',
      api_method: 'GET', mcp_enabled: 1, mcp_available: 1, mcp_tool_name: 'list_articles' },
    update: {},
  });

  await syncMcpOnlyEntries(prisma, personaApprovalEntries);
  const installed = await prisma.tbApiRegistry.findMany({ where: { code: { startsWith: 'persona_batch_' } } });
  assert.equal(installed.length, 5);
  assert.ok(installed.every(row => row.mcp_enabled === 0 && row.status === 1 && row.mcp_available === 1
    && !!row.input_schema && row.permission_code === PERSONA_APPROVAL_MANAGE));
  await prisma.tbApiRegistry.create({ data: { code: 'persona_status', name: '旧记录验证', module: 'persona-approval',
    api_path: '/legacy_persona_status', api_method: 'POST', status: 1, mcp_available: 1, mcp_enabled: 1,
    mcp_tool_name: 'legacy_no_handler', permission_code: PERSONA_APPROVAL_MANAGE } });

  const seed = randomUUID().slice(0, 8);
  const user = await prisma.tbUser.create({ data: { account: 'test_' + seed, nickname: '审批测试' } });
  const role = await prisma.tbRole.create({ data: { code: 'test_' + seed, name: '审批测试' } });
  const perm = await prisma.tbPermission.upsert({
    where: { code: PERSONA_APPROVAL_MANAGE },
    create: { code: PERSONA_APPROVAL_MANAGE, name: '数字人审批', module: 'persona-approval' },
    update: {},
  });
  await prisma.tbUserRole.create({ data: { user_id: user.id, role_id: role.id } });
  const read = await prisma.tbPermission.upsert({
    where: { code: POST_VIEW }, create: { code: POST_VIEW, name: '查看文章', module: 'post' }, update: {},
  });
  await prisma.tbRolePermission.create({ data: { role_id: role.id, permission_id: read.id, data_scope: 'all' } });
  for (const code of [USER_VIEW, USER_MANAGE]) {
    const permission = await prisma.tbPermission.upsert({
      where: { code }, create: { code, name: code, module: 'user' }, update: {},
    });
    await prisma.tbRolePermission.create({ data: { role_id: role.id, permission_id: permission.id, data_scope: 'all' } });
  }
  const session = generateToken();
  const blogUser = await getUserById(user.id);
  assert.ok(blogUser);
  await storeToken(session, blogUser);
  const { token } = await createLongTermToken(String(user.id), 1, '临时 MCP 测试');
  const batch = randomUUID(), browserBatch = randomUUID(), candidate = randomUUID(), operationId = randomUUID();
  const api = new URL('/api/persona-approvals', base);
  const endpoint = new URL('/api/mcp', base);
  const page = new URL('/c/persona-approvals?batch=' + batch, base);
  const item = { id: candidate, version: 1, summary: '脱敏测试摘要', suggestedLevel: 'summary',
    risk: '已脱敏', score: 99, sourceRef: 'opaque_example', sourceType: 'fixture',
    sourceDate: '2026-12-15', generatedBy: 'fixture' };
  const cookie = { Cookie: TOKEN_KEY + '=' + session };
  let dropResponse = false;
  const transport = (bearer: string) => new StreamableHTTPClientTransport(endpoint, {
    requestInit: { headers: { Authorization: 'Bearer ' + bearer } },
    fetch: async (input, init) => {
      const response = await fetch(input, init);
      if (dropResponse && String(init?.body).includes('"persona_batch_result"')) {
        dropResponse = false;
        await response.text();
        throw new Error('fixture: response lost');
      }
      return response;
    },
  });
  const client = new Client({ name: 'approval-test', version: '1' });
  t.after(async () => { await client.close(); await closeRedis(); await prisma.$disconnect(); });
  await client.connect(transport(token));

  const alias = 'persona_batch_dynamic_status';
  let statusName = 'persona_batch_status';
  const calls = async (name: string, args: Record<string, unknown>) =>
    client.callTool({ name: name === 'status' ? statusName : 'persona_batch_' + name, arguments: args });
  const data = async (name: string, args: Record<string, unknown>) => {
    const result = await calls(name, args);
    assert.ok(!result.isError, JSON.stringify(result));
    return JSON.stringify(result);
  };
  const status = (response: Response, expected: number) => assert.equal(response.status, expected);
  status(await fetch(api), 401);
  status(await fetch(api, { headers: cookie }), 403);
  const deniedPage = await fetch(page, { headers: cookie, redirect: 'manual' });
  status(deniedPage, 403);
  assert.match(await deniedPage.text(), /未获数字人审批权限/);
  const login = await fetch(page, { redirect: 'manual' });
  assert.equal(login.status, 307);
  assert.equal(new URL(login.headers.get('location')!, base).searchParams.get('redirect'),
    '/c/persona-approvals?batch=' + batch);

  const visible = async () => (await client.listTools()).tools.filter(tool => tool.name.startsWith('persona_batch_'));
  const admin = new URL('/api/admin/api-registry?module=persona-approval', base);
  const legacy = await prisma.tbApiRegistry.findUniqueOrThrow({ where: { code: 'persona_status' } });
  const configure = async (id: number, data: Record<string, unknown>) => fetch(admin, { method: 'PUT',
    headers: { ...cookie, 'Content-Type': 'application/json' }, body: JSON.stringify({ id, ...data }) });
  assert.deepEqual(await visible(), []);
  assert.match(await (await fetch(admin, { headers: cookie })).text(), /当前版本没有 MCP handler/);
  status(await configure(legacy.id, { mcp_enabled: 1 }), 400);
  for (const row of installed) status(await configure(row.id, { mcp_enabled: 1 }), 200);
  assert.deepEqual(await visible(), []);
  assert.ok((await client.listTools()).tools.some(tool => tool.name === 'list_articles'));
  assert.match(JSON.stringify(await calls('status', { id: batch })), /forbidden/);
  await prisma.tbRolePermission.create({ data: { role_id: role.id, permission_id: perm.id, data_scope: 'self' } });
  assert.deepEqual(await visible(), []);
  await prisma.tbRolePermission.updateMany({ where: { role_id: role.id, permission_id: perm.id }, data: { data_scope: 'all' } });
  assert.equal((await visible()).length, 5);
  const statusRow = installed.find(row => row.code === 'persona_batch_status')!;
  status(await configure(statusRow.id, { mcp_tool_name: alias }), 200);
  await syncMcpOnlyEntries(prisma, personaApprovalEntries);
  assert.ok((await visible()).some(tool => tool.name === alias));
  assert.ok(!(await visible()).some(tool => tool.name === statusName));
  const refused = async (name: string) => {
    try {
      const result = await client.callTool({ name, arguments: { id: batch } });
      assert.equal(result.isError, true);
    } catch (error) {
      assert.match(String(error), /not found|unknown tool/i);
    }
  };
  await refused(statusName);
  statusName = alias;
  status(await configure(statusRow.id, { mcp_enabled: 0 }), 200);
  assert.ok(!(await visible()).some(tool => tool.name === alias));
  await refused(alias);
  await syncMcpOnlyEntries(prisma, personaApprovalEntries);
  assert.ok(!(await visible()).some(tool => tool.name === alias));
  status(await configure(statusRow.id, { mcp_enabled: 1, status: 0 }), 200);
  assert.ok(!(await visible()).some(tool => tool.name === alias));
  await refused(alias);
  status(await configure(statusRow.id, { status: 1 }), 200);
  status(await configure(statusRow.id, { permission_code: USER_MANAGE }), 400);
  status(await fetch(api, { headers: cookie }), 200);
  status(await fetch(api, { headers: { Authorization: 'Bearer ' + token } }), 401);
  status(await fetch(page, { headers: cookie }), 200);

  const rejected = randomUUID(), deferred = randomUUID();
  await data('upsert', { id: batch, title: '审批集成测试', ready: true,
    candidates: [item, { ...item, id: rejected, summary: '不发布的测试项' },
      { ...item, id: deferred, summary: '暂缓的测试项' }] });
  assert.match(await data('status', { id: batch }), /ready/);
  assert.match(JSON.stringify(await calls('status', { id: batch, raw: 'private_fixture' })), /invalid_approval/);

  assert.doesNotMatch(await data('list', {}), new RegExp(batch));
  assert.match(JSON.stringify(await calls('decisions', { id: batch })), /approval_conflict/);
  const patch = (body: Record<string, unknown>) => fetch(new URL('/api/persona-approvals/' + batch, base), {
    method: 'PATCH', headers: { ...cookie, Origin: base.origin, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  status(await patch({ action: 'decide', candidateId: candidate, decision: 'approve', level: 'summary', revision: 1 }), 200);
  assert.doesNotMatch(await data('list', {}), new RegExp(batch));
  status(await patch({ action: 'decide', candidateId: rejected, decision: 'reject', level: 'none', revision: 2 }), 200);
  status(await patch({ action: 'decide', candidateId: deferred, decision: 'defer', level: 'none', revision: 3 }), 200);
  status(await patch({ action: 'submit', revision: 4 }), 200);
  assert.match(await data('list', {}), new RegExp(batch));
  await data('result', { id: batch, action: 'claim', operationId });
  const decisions = await data('decisions', { id: batch });
  assert.match(decisions, /脱敏测试摘要/);
  assert.doesNotMatch(decisions, /不发布的测试项|暂缓的测试项/);
  for (const candidateId of [rejected, deferred]) {
    const result = await calls('result', { id: batch, action: 'result', operationId, candidateId,
      result: 'published', publicVersion: 'forbidden_version' });
    assert.match(JSON.stringify(result), /approval_conflict/);
  }
  const receipt = { id: batch, action: 'result', operationId, candidateId: candidate, result: 'published', publicVersion: 'version_1' };
  dropResponse = true;
  await assert.rejects(calls('result', receipt), /response lost/);
  assert.match(await data('decisions', { id: batch }), /version_1/);
  await data('result', receipt);
  await data('result', { id: batch, action: 'finish', operationId });
  assert.equal(await prisma.tbPersonaApprovalAudit.count({ where: { batch_id: batch,
    action: 'persona_batch_result:result' } }), 2);
  assert.equal((await prisma.tbPersonaApprovalBatch.findUniqueOrThrow({ where: { id: batch } })).status, 'completed');
  assert.doesNotMatch(await data('list', {}), new RegExp(batch));

  await prisma.tbRolePermission.deleteMany({ where: { role_id: role.id, permission_id: perm.id } });
  assert.deepEqual(await visible(), []);
  assert.match(JSON.stringify(await calls('status', { id: batch })), /forbidden/);
  status(await fetch(api, { headers: cookie }), 403);
  if (process.env.PERSONA_TEST_BROWSER_FIXTURE) {
    await prisma.tbRolePermission.create({ data: { role_id: role.id, permission_id: perm.id, data_scope: 'all' } });
    await data('upsert', { id: browserBatch, title: '手机验收批次', ready: true, candidates: [
      ...['甲', '乙', '丙', '丁'].map(summary => ({ ...item, id: randomUUID(), summary })),
    ] });
    await writeFile(process.env.PERSONA_TEST_BROWSER_FIXTURE, JSON.stringify({ session, batch: browserBatch }), { mode: 0o600 });
  }
});
