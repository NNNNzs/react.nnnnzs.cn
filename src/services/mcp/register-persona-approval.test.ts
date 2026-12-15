import assert from 'node:assert/strict';
import test from 'node:test';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { PERSONA_APPROVAL_MANAGE } from '@/constants/permissions';
import type { AuthUser } from '@/types/auth';
import { registerPersonaApprovalTools } from './register-persona-approval';

const ltk = new Headers({ authorization: 'Bearer LTK_fixture' });
const user: AuthUser = { id: 1, account: 'fixture', nickname: 'fixture', avatar: null, roles: ['fixture'],
  permissions: [PERSONA_APPROVAL_MANAGE], dataScopes: { [PERSONA_APPROVAL_MANAGE]: 'all' } };
const unassigned = { ...user, permissions: [] };
const input = { name: 'persona_batch_status', arguments: { id: 'fixture' } };

async function withMcp(
  t: { after: (callback: () => Promise<void>) => void },
  headers: Headers,
  actor: AuthUser,
  reload: () => Promise<AuthUser | null>,
) {
  const server = new McpServer({ name: 'approval-fixture', version: '1' }, { capabilities: { tools: {} } });
  server.registerTool('fixture_general_tool', { description: 'Unrelated blog tool' }, async () => ({ content: [] }));
  registerPersonaApprovalTools(server, headers, actor, reload);
  const client = new Client({ name: 'approval-test', version: '1' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  t.after(async () => { await client.close(); await server.close(); });
  await server.connect(serverTransport);
  await client.connect(clientTransport);
  return client;
}

test('审批工具通过 MCP 协议发现，未授予 all 或非 LTK 时不可见也不能猜名字调用', async t => {
  for (const [headers, actor] of [
    [ltk, unassigned],
    [ltk, { ...user, dataScopes: { [PERSONA_APPROVAL_MANAGE]: 'self' } }],
    [new Headers({ authorization: 'Bearer session-fixture' }), user],
  ] as const) {
    const client = await withMcp(t, headers, actor, async () => assert.fail('未注册的工具不能执行'));
    assert.deepEqual((await client.listTools()).tools.map(tool => tool.name), ['fixture_general_tool']);
    try {
      assert.equal((await client.callTool(input)).isError, true);
    } catch (error) {
      assert.match(String(error), /not found|unknown tool|disabled|method not found/i);
    }
  }
});

test('发现后撤权或权限查询故障都阻止工具执行，且不回显内部错误', async t => {
  let fault = false;
  const client = await withMcp(t, ltk, user, async () => {
    if (fault) throw new Error('internal fixture');
    return unassigned;
  });
  const { tools } = await client.listTools();
  assert.deepEqual(tools.map(tool => tool.name).filter(name => name !== 'fixture_general_tool').sort(), [
    'persona_batch_decisions', 'persona_batch_list', 'persona_batch_result', 'persona_batch_status', 'persona_batch_upsert',
  ]);
  for (const [hasFault, code] of [[false, 'forbidden'], [true, 'unavailable']] as const) {
    fault = hasFault;
    const result = await client.callTool(input);
    assert.equal(result.isError, true);
    assert.match(JSON.stringify(result), new RegExp(code));
    assert.doesNotMatch(JSON.stringify(result), /internal fixture/);
  }
});
