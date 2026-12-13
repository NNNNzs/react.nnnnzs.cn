import assert from 'node:assert/strict';
import test from 'node:test';
import { NextRequest } from 'next/server';
import redis from './redis';
import type { AuthUser } from '@/types/auth';

const viewer: AuthUser = {
  id: 7, account: 'editor', nickname: '编辑', roles: [], avatar: null,
  permissions: ['post:view'], dataScopes: { 'post:view': 'self' },
};
const admin = { ...viewer, dataScopes: { 'post:view': 'all' } };
const base = { content: '正文', hide: '0', is_delete: 0, created_by: 7, path: '/2026/01/01/first', slug: 'first' };
const posts = [
  { ...base, id: 1, title: '公开' },
  { ...base, id: 2, title: '自己', hide: '1' },
  { ...base, id: 3, title: '他人', hide: '1', created_by: 8 },
  { ...base, id: 4, title: '回收站', is_delete: 1 },
  { ...base, id: 5, title: '重名' },
  { ...base, id: 6, title: '重名' },
];

// 只模拟这些查询使用的 Prisma 标量与布尔条件，未识别字段不会命中。
type Where = Record<string, unknown>;
function matches(row: Where, where: Where): boolean {
  return Object.entries(where).every(([key, value]) => {
    if (key === 'AND') return [value].flat().every(filter => matches(row, filter as Where));
    if (key === 'OR') return (value as Where[]).some(filter => matches(row, filter));
    if (key === 'legacy_paths') return row.id === 1 && row.path === (value as Where).array_contains;
    return row[key] === value;
  });
}
const select = ({ where }: { where: Where }) => posts.filter(row => matches(row, where));
const updates: unknown[] = [];
globalThis.prisma = {
  tbPostIndexJob: {},
  contentTopic: {}, contentDraft: {}, contentDraftSlide: {}, contentAsset: {},
  tbAiTemplate: {}, tbAiTemplateVersion: {}, tbCollectionPost: { findMany: () => [] },
  tbUserRole: { findMany: () => [{ role_id: 1 }] },
  tbRolePermission: { findMany: () => [{ permission: { code: 'post:view' }, data_scope: 'self' }] },
  tbPost: {
    fields: { slug: true }, findMany: select, count: (args: { where: Where }) => select(args).length,
    findUnique: (args: { where: Where }) => select(args)[0] ?? null,
    update: (args: unknown) => { updates.push(args); return { visitors: 2 }; },
  },
} as unknown as typeof globalThis.prisma;

const { getPostById, getPostByTitle, getPostList } = await import('@/services/post');
const { GET: list } = await import('@/app/api/post/list/route');
const { GET: seo } = await import('@/app/api/post/seo-audit/route');
const { GET: detail } = await import('@/app/api/post/detail/route');
const { GET: byId } = await import('@/app/api/post/[id]/route');
const { PUT: fav } = await import('@/app/api/post/fav/route');
const { proxy } = await import('@/proxy');
const { API_REGISTRY } = await import('./api-registry');
const { handleMcpToApi } = await import('./mcp-adapter');
const request = (path: string) => new NextRequest('https://www.nnnnzs.cn' + path);

test('匿名详情、标题和访问计数只允许公开文章，响应只选计数', async () => {
  for (const id of [2, 3, 4]) {
    assert.equal((await detail(request('/api/post/detail?id=' + id))).status, 404);
    assert.equal((await fav(request('/api/post/fav?type=visitors&id=' + id))).status, 404);
  }
  for (const id of ['2', '自己', '他人', '重名', '4']) {
    assert.equal((await byId(request('/api/post/' + id), { params: Promise.resolve({ id }) })).status, 404);
  }
  assert.equal(updates.length, 0);
  assert.equal((await fav(request('/api/post/fav?type=visitors&id=1'))).status, 200);
  assert.deepEqual(updates[0], {
    where: { id: 1, hide: '0', is_delete: 0 }, data: { visitors: { increment: 1 } },
    select: { id: true, likes: true, visitors: true },
  });
  assert.equal((await getPostByTitle('公开'))?.id, 1);
  assert.equal(await getPostByTitle('重名', admin), null);
});

test('已登录作者只读自己的隐藏文章，详情、列表、SEO 审计不可共享缓存', async t => {
  t.mock.method(redis, 'get', async () => JSON.stringify({ id: viewer.id, roles: [] }));
  t.mock.method(redis, 'expire', async () => 1);
  const signed = (path: string) => new NextRequest('https://www.nnnnzs.cn' + path, {
    headers: { authorization: 'Bearer editor' },
  });
  const own = await detail(signed('/api/post/detail?id=2'));
  assert.equal((await own.json()).data.id, 2);
  assert.equal(own.headers.get('cache-control'), 'private, no-store');
  assert.equal((await detail(signed('/api/post/detail?id=3'))).status, 404);
  assert.equal((await list(signed('/api/post/list?hide=1&created_by=8'))).status, 403);
  for (const handler of [list, seo]) {
    const response = await handler(signed('/api/post/list?hide=1'));
    assert.equal(response.headers.get('cache-control'), 'private, no-store');
    assert.deepEqual((await response.json()).data.record.map((row: { id: number }) => row.id), [2]);
  }
});

test('可见性在列表计数和单篇读取前生效，回收站须显式授权', async () => {
  const params = { pageNum: 1, pageSize: 10, hide: 'all' };
  assert.equal((await getPostList(params)).total, 3);
  assert.equal((await getPostList(params, viewer)).total, 4);
  assert.equal((await getPostList(params, admin)).total, 5);
  const recycle = { ...viewer, permissions: ['post:view_deleted'], dataScopes: { 'post:view_deleted': 'self' } };
  assert.equal(await getPostById(4, recycle), null);
  assert.equal(await getPostById(4, admin, { includeDeleted: true }), null);
  assert.equal((await getPostById(4, recycle, { includeDeleted: true }))?.id, 4);
});

test('MCP 按 ID、标题、列表执行相同的权限过滤，拒绝混传与重名', async () => {
  const call = (args: Where, user = viewer, tool = 'get_article') => handleMcpToApi(
    API_REGISTRY.find(entry => entry.mcpToolName === tool)!, args, user, new Headers(),
  );
  for (const args of [{ id: 3 }, { title: '他人' }, { id: 4 }, { title: '重名' }, { id: 1, title: '自己' }]) {
    assert.equal((await call(args)).isError, true);
  }
  assert.equal((await call({ id: 2 }, { ...viewer, permissions: [] })).isError, true);
  assert.equal(JSON.parse((await call({ title: '自己' })).content[0].text).id, 2);
  assert.equal(JSON.parse((await call({ id: 3 }, admin)).content[0].text).id, 3);
  const list = JSON.parse((await call({ hide: '1' }, viewer, 'list_articles')).content[0].text);
  assert.deepEqual(list.record.map((post: { id: number }) => post.id), [2]);
});

test('旧路径只按已登记地址跳转到 canonical，拒绝同名兜底', async () => {
  const redirect = await proxy(request(base.path + '?src=test'));
  assert.equal(redirect.status, 308);
  assert.equal(redirect.headers.get('location'), 'https://www.nnnnzs.cn/post/first?src=test');
  assert.equal((await proxy(request('/2025/01/01/公开'))).status, 404);
});
