/** 仅针对隔离的本机 Next + MariaDB/MySQL + Redis 运行。 */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { writeFile } from 'node:fs/promises';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { PERSONA_APPROVAL_MANAGE, POST_VIEW } from '@/constants/permissions';
import { generateToken, storeToken, TOKEN_KEY } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import { closeRedis } from '@/lib/redis';
import { createLongTermToken } from '@/services/token';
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

  const calls = async (name: string, args: Record<string, unknown>) =>
    client.callTool({ name: 'persona_batch_' + name, arguments: args });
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
  assert.deepEqual(await visible(), []);
  assert.ok((await client.listTools()).tools.some(tool => tool.name === 'list_articles'));
  assert.match(JSON.stringify(await calls('status', { id: batch })), /forbidden/);
  await prisma.tbRolePermission.create({ data: { role_id: role.id, permission_id: perm.id, data_scope: 'self' } });
  assert.deepEqual(await visible(), []);
  await prisma.tbRolePermission.updateMany({ where: { role_id: role.id, permission_id: perm.id }, data: { data_scope: 'all' } });
  assert.equal((await visible()).length, 5);
  status(await fetch(api, { headers: cookie }), 200);
  status(await fetch(api, { headers: { Authorization: 'Bearer ' + token } }), 401);
  status(await fetch(page, { headers: cookie }), 200);

  await data('upsert', { id: batch, title: '审批集成测试', ready: true, candidates: [item] });
  assert.doesNotMatch(await data('list', {}), new RegExp(batch));
  assert.match(JSON.stringify(await calls('decisions', { id: batch })), /approval_conflict/);
  const patch = (body: Record<string, unknown>) => fetch(new URL('/api/persona-approvals/' + batch, base), {
    method: 'PATCH', headers: { ...cookie, Origin: base.origin, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  status(await patch({ action: 'decide', candidateId: candidate, decision: 'approve', level: 'summary', revision: 1 }), 200);
  assert.doesNotMatch(await data('list', {}), new RegExp(batch));
  status(await patch({ action: 'submit', revision: 2 }), 200);
  assert.match(await data('list', {}), new RegExp(batch));
  await data('result', { id: batch, action: 'claim', operationId });
  assert.match(await data('decisions', { id: batch }), /脱敏测试摘要/);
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
