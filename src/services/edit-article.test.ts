import test, { mock } from 'node:test';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import redis from '@/lib/redis';
import { POST_CREATE, POST_EDIT } from '@/constants/permissions';

const user = {
  id: 7, account: 'editor', nickname: '编辑', avatar: null, roles: [],
  permissions: [POST_EDIT, POST_CREATE], dataScopes: { [POST_EDIT]: 'self' },
};
const post = {
  id: 1, title: '文章', path: '/post/article', slug: 'article',
  created_by: 7, content: '正文', hide: '0', is_delete: 0, visitors: 0,
};
const events: string[] = [];
const tx = {
  $queryRaw: async () => [],
  tbPost: {
    findFirst: () => null,
    create: ({ data }: { data: { tags: string } }) => {
      events.push('create:' + data.tags);
      return { ...data, id: 123 };
    },
    findUnique: ({ where }: { where: { id: number } }) => where.id === 1 ? post : { ...post, created_by: 8 },
    update: ({ data }: { data: { tags?: string } }) => {
      events.push(data.tags === undefined ? 'post' : 'tags:' + data.tags);
      return { ...post, ...data };
    },
  },
  tbCollection: { findFirst: () => ({ id: 5 }), update: () => {} },
  tbCollectionPost: {
    findMany: () => [], findFirst: () => null, count: () => 1,
    deleteMany: ({ where }: { where: { collection_id: number } }) => events.push('remove:' + where.collection_id),
    createMany: ({ data }: { data: { collection_id: number }[] }) => events.push('add:' + data[0].collection_id),
  },
  tbEntityChangeLog: { createMany: () => events.push('log') },
  tbPostVersion: {
    findFirst: () => null,
    create: ({ data }: { data: { post_id: number } }) => {
      if (data.post_id !== 123) throw Error('版本写入失败');
      return data;
    },
  },
  tbPostIndexJob: { upsert: () => events.push('index') },
};

globalThis.prisma = {
  tbPostIndexJob: {}, tbCollectionPost: tx.tbCollectionPost,
  contentTopic: {}, contentDraft: {}, contentDraftSlide: {}, contentAsset: {},
  tbAiTemplate: {}, tbAiTemplateVersion: {}, tbPost: { fields: { slug: true } },
  tbUserRole: { findMany: () => [{ role_id: 1 }] },
  tbRolePermission: { findMany: () => user.permissions.map(code => ({ permission: { code }, data_scope: 'self' })) },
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

// 在路由导入前替换 Next.js 的请求上下文，记录失效范围，离线测试不执行真实预热。
const requireModule = createRequire(import.meta.url);
const invalidations: string[] = [];
mock.method(requireModule('next/cache'), 'revalidateTag', (tag: string) => invalidations.push('tag:' + tag));
mock.method(requireModule('next/cache'), 'revalidatePath', (path: string) => invalidations.push('path:' + path));
mock.method(requireModule('next/server'), 'after', () => {});
const { NextRequest } = await import('next/server');
const { POST } = await import('@/app/api/post/create/route');
const { embeddingQueue } = await import('@/services/embedding/embedding-queue');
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

test('创建入口均按 ID 和 slug 入合集，非法合集参数在 HTTP 写入前被拒绝', async t => {
  t.mock.method(redis, 'get', async () => JSON.stringify({ id: 7, roles: [] }));
  t.mock.method(redis, 'expire', async () => 1);
  t.mock.method(embeddingQueue, 'add', () => {});
  const create = getEntryByCode('post_create')!.handler!;
  const input = { title: '文章', content: '正文', slug: 'article', collections: '3, notes, 3' };
  const call = (body: object) => POST(new NextRequest('https://www.nnnnzs.cn/api/post/create', {
    method: 'POST', headers: { authorization: 'Bearer editor' }, body: JSON.stringify(body),
  }));

  events.length = 0;
  assert.equal((await call({ ...input, collections: [3] })).status, 400);
  assert.deepEqual(events, []);
  invalidations.length = 0;
  await create({ ...input, tags: ' AI , , Vue ' }, user);
  const expectedCache = invalidations.splice(0);
  assert.ok(expectedCache.includes('tag:post'));
  const expected = events.filter(e => e !== 'log');
  assert.deepEqual(expected, ['create:AI,Vue', 'add:3', 'add:5', 'post', 'index', 'commit']);
  events.length = 0;
  const response = await call({ ...input, tags: [' AI ', ' ', ' Vue '] });
  assert.equal(response.status, 200);
  assert.deepEqual(events.filter(e => e !== 'log'), expected);
  assert.deepEqual(invalidations, expectedCache);
});

test('更新入口均透传合集增删，并在落库前清理标签空白', async t => {
  t.mock.method(redis, 'get', async () => JSON.stringify({ id: 7, roles: [] }));
  t.mock.method(redis, 'expire', async () => 1);
  const changes = { add_to_collections: '3,notes', remove_from_collections: '8' };
  events.length = 0;
  invalidations.length = 0;
  await mcp({ id: 1, ...changes, tags: ' AI , , Vue ' }, user);
  const expectedCache = invalidations.splice(0);
  assert.ok(expectedCache.includes('tag:post'));
  const expected = events.filter(e => e !== 'log');
  assert.deepEqual(expected, ['add:3', 'add:5', 'remove:8', 'tags:AI,Vue', 'commit']);
  for (const [method, handler] of [['PUT', PUT], ['PATCH', PATCH]] as const) {
    events.length = 0;
    const response = await handler(new NextRequest('https://www.nnnnzs.cn/api/post/1', {
      method, headers: { authorization: 'Bearer editor' },
      body: JSON.stringify({ ...changes, tags: [' AI ', ' ', ' Vue '] }),
    }), { params: Promise.resolve({ id: '1' }) });
    assert.equal(response.status, 200);
    assert.deepEqual(events.filter(e => e !== 'log'), expected);
    assert.deepEqual(invalidations.splice(0), expectedCache);
  }
});
