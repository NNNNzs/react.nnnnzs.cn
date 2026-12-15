import assert from 'node:assert/strict';
import test from 'node:test';
import { PERSONA_APPROVAL_MANAGE } from '@/constants/permissions';
import type { AuthUser } from '@/types/auth';
import { personaApprovalEntries } from '@/services/mcp/persona-approval-entries';
import { canUseMcpEntry, resolveMcpRegistryEntries, type McpRegistryRow } from './mcp-registry-config';

const code = 'persona_batch_status';
const binding: McpRegistryRow = { code, status: 1, mcp_enabled: 1,
  mcp_tool_name: 'admin_chosen_status', permission_code: PERSONA_APPROVAL_MANAGE };

test('只有数据库启用、有真实 handler、名称不冲突且权限绑定正确的工具可暴露', () => {
  for (const row of [
    { status: 0 }, { mcp_enabled: 0 }, { mcp_tool_name: null }, { mcp_tool_name: 'bad name' },
    { permission_code: null }, { permission_code: 'user:manage' }, { code: 'persona_status' },
  ]) {
    assert.deepEqual(resolveMcpRegistryEntries([{ ...binding, ...row }], personaApprovalEntries), []);
  }
  const [entry] = resolveMcpRegistryEntries([binding], personaApprovalEntries);
  assert.equal(entry.mcpToolName, 'admin_chosen_status');
  assert.equal(entry.code, code);
  assert.equal(typeof entry.handler, 'function');
  assert.equal(entry.mcpInput?.safeParse({ id: 'fixture', unrecognized: true }).success, false);
  assert.deepEqual(resolveMcpRegistryEntries([binding, {
    ...binding, code: 'persona_batch_upsert',
  }], personaApprovalEntries), []);
});

test('审批工具权限同时约束 LTK、显式角色权限与全部数据范围', () => {
  const [entry] = resolveMcpRegistryEntries([binding], personaApprovalEntries);
  const user: AuthUser = { id: 1, account: 'test', nickname: 'test', avatar: null, roles: ['reviewer'],
    permissions: [PERSONA_APPROVAL_MANAGE], dataScopes: { [PERSONA_APPROVAL_MANAGE]: 'all' } };
  const headers = new Headers({ authorization: 'Bearer LTK_test' });
  assert.equal(canUseMcpEntry(entry, user, headers), true);
  assert.equal(canUseMcpEntry(entry, user, new Headers()), false);
  assert.equal(canUseMcpEntry(entry, { ...user, permissions: ['user:manage'], roles: ['admin'] }, headers), false);
  assert.equal(canUseMcpEntry(entry, { ...user, dataScopes: { [PERSONA_APPROVAL_MANAGE]: 'self' } }, headers), false);
});
