import test from 'node:test';
import assert from 'node:assert/strict';
import { NextRequest } from 'next/server';
import redis from '@/lib/redis';
import { POST_EDIT } from '@/constants/permissions';

const user = {
  id: 7, account: 'editor', nickname: '编辑', avatar: null, roles: [],
  permissions: [POST_EDIT], dataScopes: { [POST_EDIT]: 'self' },
};
const post = {
  id: 1, title: '文章', path: '/post/article', slug: 'article',
  created_by: 7, content: '正文', hide: '0', is_delete: 0, visitors: 0,
};
const events: string[] = [];
const tx = {
  $queryRaw: async () => [],
  tbPost: {
    findUnique: ({ where }: { where: { id: number } }) => where.id === 1 ? post : { ...post, created_by: 8 },
    update: ({ data }: { data: object }) => { events.push('post'); return { ...post, ...data }; },
  },
  tbCollection: { findFirst: () => ({ id: 5 }), update: () => {} },
  tbCollectionPost: {
    findMany: () => [], findFirst: () => null, count: () => 1,
    createMany: ({ data }: { data: { collection_id: number }[] }) => events.push('add:' + data[0].collection_id),
  },
  tbEntityChangeLog: { createMany: () => events.push('log') },
  tbPostVersion: { findFirst: () => null, create: () => { throw Error('版本写入失败'); } },
};

globalThis.prisma = {
  tbPostIndexJob: {},
  contentTopic: {}, contentDraft: {}, contentDraftSlide: {}, contentAsset: {},
  tbAiTemplate: {}, tbAiTemplateVersion: {}, tbPost: { fields: { slug: true } },
  tbUserRole: { findMany: () => [{ role_id: 1 }] },
  tbRolePermission: { findMany: () => [{ permission: { code: POST_EDIT }, data_scope: 'self' }] },
  async $transaction(run: (client: typeof tx) => Promise<unknown>) {
    try {
      const result = await run(tx);
      events.push('commit');
      return result;
    } catch (error) {
      events.push('rollback');
      throw error;
    }
  },
} as unknown as typeof globalThis.prisma;

const { PUT, PATCH } = await import('@/app/api/post/[id]/route');
const { getEntryByCode } = await import('@/lib/api-registry');
const mcp = getEntryByCode('post_update')!.handler!;

test('PUT、PATCH 和 MCP 统一校验作者并返回相同结果', async t => {
  t.mock.method(redis, 'get', async () => JSON.stringify({ id: 7, roles: [] }));
  t.mock.method(redis, 'expire', async () => 1);
  const expected = await mcp({ id: 1, visitors: 2 }, user);
  await assert.rejects(mcp({ id: 2, visitors: 2 }, user), /无权限/);
  for (const method of ['PUT', 'PATCH']) {
    const call = (id: string, body: object) => (method === 'PUT' ? PUT : PATCH)(
      new NextRequest('https://www.nnnnzs.cn/api/post/' + id, {
        method, headers: { authorization: 'Bearer editor' }, body: JSON.stringify(body),
      }), { params: Promise.resolve({ id }) },
    );
    assert.equal((await call('2', { visitors: 2 })).status, 403);
    assert.equal((await call('1', { hide: 'invalid' })).status, 400);
    const response = await call('1', { visitors: 2 });
    assert.equal(response.status, 200);
    const actual = (await response.json()).data;
    assert.deepEqual({ ...actual, updated: null }, { ...expected as object, updated: null });
  }
  assert.equal(events.filter(e => e === 'commit').length, 3);
});

test('MCP 合集 ID 和 slug 与正文、日志、版本共用事务，失败不提交', async () => {
  events.length = 0;
  await assert.rejects(mcp({ id: 1, content: '改写', add_to_collections: '3,notes' }, user), /版本写入失败/);
  assert.deepEqual(events.filter(e => e !== 'log'), ['add:3', 'add:5', 'post', 'rollback']);
  assert.ok(events.includes('log'));
});
