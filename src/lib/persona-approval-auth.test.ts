import assert from 'node:assert/strict';
import test from 'node:test';
import type { AuthUser } from '@/types/auth';
import { canManagePersonaApproval, hasPersonaApprovalLtk } from '@/lib/persona-approval-auth';
import { PERSONA_APPROVAL_MANAGE } from '@/constants/permissions';
import { canUseMcpEntry } from '@/lib/mcp-registry-config';
import { personaApprovalEntries } from '@/services/mcp/persona-approval-entries';
import { BodyError, permitApprovalOrigin, readApprovalJson } from '@/lib/persona-approval-http';

const keeper: AuthUser = { account: 'test', nickname: 'test', avatar: '', id: 7, roles: ['editor'],
  permissions: [PERSONA_APPROVAL_MANAGE], dataScopes: { [PERSONA_APPROVAL_MANAGE]: 'all' } };

test('可分配权限覆盖任意角色，但仅授予 all 时可读写共享审批', () => {
  assert.equal(canManagePersonaApproval(null), false);
  assert.equal(canManagePersonaApproval({ ...keeper, roles: ['admin'], permissions: ['user:manage'] }), false);
  assert.equal(canManagePersonaApproval({ ...keeper, dataScopes: { [PERSONA_APPROVAL_MANAGE]: 'self' } }), false);
  assert.equal(canManagePersonaApproval(keeper), true);
});

test('MCP 仅接受经过账号授权的现有 LTK Bearer，审批 HTTP 仍用博客会话', () => {
  const ltk = new Headers({ authorization: 'Bearer LTK_fixture' });
  assert.equal(hasPersonaApprovalLtk(ltk), true);
  assert.equal(hasPersonaApprovalLtk(new Headers({ cookie: 'token=LTK_fixture' })), false);
  assert.equal(hasPersonaApprovalLtk(new Headers({ authorization: 'Bearer reader-fixture' })), false);
  assert.equal(canUseMcpEntry(personaApprovalEntries[0], null, ltk), false);
  assert.equal(canUseMcpEntry(personaApprovalEntries[0], keeper, ltk), true);
});

test('browser changes require the expected origin and JSON has a hard streaming cap', async () => {
  const url = 'https://unit.example.test/api/persona-approvals/batch-1';
  assert.equal(permitApprovalOrigin(new Request(url)), false);
  assert.equal(permitApprovalOrigin(new Request(url, { headers: { Origin: 'https://unit.example.test' } })), true);
  assert.equal(permitApprovalOrigin(new Request(url, { headers: { Origin: 'https://foreign.example.test', 'Sec-Fetch-Site': 'cross-site' } })), false);
  const json = (body: string) => new Request(url, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body });
  assert.deepEqual(await readApprovalJson(json('{"a":1}'), 10), { a: 1 });
  await assert.rejects(readApprovalJson(json('{"a":"longer than expected"}'), 10), (e) => e instanceof BodyError && e.status === 413);
  await assert.rejects(readApprovalJson(json('{'), 10), (e) => e instanceof BodyError && e.status === 400);
});
