import assert from 'node:assert/strict';
import test from 'node:test';
import type { AuthUser } from '@/types/auth';
import { authenticatePersonaHermes, isPersonaApprovalAdmin, permitApprovalOriginForMcp } from '@/lib/persona-approval-auth';
import { BodyError, permitApprovalOrigin, readApprovalJson } from '@/lib/persona-approval-http';

const keeper: AuthUser = { account: 'test', nickname: 'test', avatar: '', id: 7, roles: ['admin'], permissions: ['user:manage'], dataScopes: {'user:manage':'all'} };
const hermesSecret = 'a'.repeat(43);

test('only an explicitly configured administrator account can approve', () => {
  assert.equal(isPersonaApprovalAdmin(null, '7'), false);
  assert.equal(isPersonaApprovalAdmin(keeper, undefined), false);
  assert.equal(isPersonaApprovalAdmin(keeper, '8'), false);
  assert.equal(isPersonaApprovalAdmin({ ...keeper, roles: ['editor'] }, '7'), false);
  assert.equal(isPersonaApprovalAdmin(keeper, '7'), true);
});

test('Hermes is scoped to its own high-entropy bearer and machine calls', () => {
  assert.equal(authenticatePersonaHermes(null, hermesSecret), false);
  assert.equal(authenticatePersonaHermes('Bearer reader-example', hermesSecret), false);
  assert.equal(authenticatePersonaHermes(`Bearer ${'b'.repeat(43)}`, hermesSecret), false);
  assert.equal(authenticatePersonaHermes(`Bearer ${hermesSecret}`, undefined), false);
  assert.equal(authenticatePersonaHermes(`Bearer ${hermesSecret}`, hermesSecret), true);
  assert.equal(permitApprovalOriginForMcp(new Request('https://example.test')), true);
  assert.equal(permitApprovalOriginForMcp(new Request('https://example.test', { headers: { Origin: 'https://example.test' } })), false);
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
