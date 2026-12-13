import assert from 'node:assert/strict';
import test from 'node:test';
import { randomUUID } from 'node:crypto';
import { QdrantClient } from '@qdrant/js-client-rest';
import { appendConfirmedImages } from '@/services/content-creation';
import { createEmitDraftPatchTool } from '@/services/ai/tools/create-tools/agent-tools';
import { getPostVersion } from '@/services/post-version';
import { prisma } from '@/lib/prisma';
import { editArticle, createArticle, rollbackArticle, deleteArticle, restoreArticle } from '@/modules/post';
import { dueIndexJobs, processIndexJob, type IndexWriter } from '@/services/embedding/index-outbox';
import { embeddingQueue, indexWriter } from '@/services/embedding/embedding-queue';
import { insertVectors, searchSimilarVectors, stageMetadata } from '@/services/embedding/vector-store';
import { QDRANT_COLLECTION_CONFIG } from '@/lib/qdrant';

const url = new URL(process.env.DATABASE_URL ?? '');
assert.ok(url.hostname === '127.0.0.1' && url.pathname.endsWith('_test'), '仅允许本机临时测试库');
assert.equal(process.env.QDRANT_URL, 'http://127.0.0.1:6333');
const q = new QdrantClient({ url: process.env.QDRANT_URL, checkCompatibility: false });
globalThis.qdrant = q;
globalThis.qdrantConfigExpire = Infinity;
const name = 'it_' + randomUUID().replaceAll('-', '');
Object.assign(QDRANT_COLLECTION_CONFIG, { COLLECTION_NAME: name });
const embedding = Array.from({ length: 1024 }, (_, i) => i === 0 ? 1 : 0);
const writer: IndexWriter = {
  discard: indexWriter.discard,
  async stage({ post, lease, job }) {
    return insertVectors(Array.from({ length: 105 }, (_, chunkIndex) => ({
      postId: job.post_id, chunkIndex, chunkText: post.content, title: post.title ?? '',
      hide: post.hide ?? '0', embedding, createdAt: Date.now(),
    })), lease);
  },
};

test('真实数据库事务、并发版本、索引可见性与租约恢复', async t => {
  t.mock.method(embeddingQueue, 'add', () => {});
  const log = console.error;
  t.mock.method(console, 'error', (...args: unknown[]) => {
    if (!String(args[0]).startsWith('[缓存刷新]')) log(...args);
  });
  await q.createCollection(name, { vectors: { size: 1024, distance: 'Cosine' } });
  t.after(async () => {
    embeddingQueue.stop();
    await prisma.$disconnect();
    await q.deleteCollection(name);
  });
  const tag = name.slice(0, 12);
  const user = await prisma.tbUser.create({ data: { account: tag, nickname: tag } });
  const draft = await prisma.contentDraft.create({ data: { title: tag, created_by: user.id } });
  const image = { imageUrl: 'https://example.org/' + tag };
  const count = () => prisma.contentAsset.count({ where: { created_by: user.id } });
  let emitted = false;
  const proposal = createEmitDraftPatchTool({
    draftId: draft.id, actorUserId: user.id, emitPatch: () => { emitted = true; },
  });
  await proposal.invoke({ addImages: [image] });
  assert.equal(emitted, true);
  assert.equal(await count(), 0, '丢弃提案后不应留下素材');
  await Promise.all([1, 2].map(() => appendConfirmedImages(draft.id, user.id, [image, image], user.id)));
  assert.equal(await count(), 1);
  assert.equal(await prisma.contentDraftAsset.count({ where: { draft_id: draft.id } }), 1);
  await assert.rejects(appendConfirmedImages(draft.id, user.id, [{ imageUrl: image.imageUrl + '2' }], -1), /无权访问/);
  assert.equal(await count(), 1, '关联失败应撤销素材创建');
  const actor = { ...user, permissions: ['post:create', 'post:edit', 'post:delete', 'post:restore'], roles: [],
    dataScopes: { 'post:edit': 'self', 'post:delete': 'self', 'post:restore': 'self' } };
  const group = await prisma.tbCollection.create({ data: { title: tag, slug: tag } });
  const { id } = await createArticle(actor, { title: tag, slug: tag.replace('_', '-'), content: 'v1' });
  const read = () => prisma.tbPost.findUniqueOrThrow({ where: { id } });
  const job = () => prisma.tbPostIndexJob.findUniqueOrThrow({ where: { post_id: id } });
  const search = () => searchSimilarVectors(embedding, 3, undefined, 0);
  assert.ok((await dueIndexJobs()).some(j => j.post_id === id));
  await q.upsert(name, { wait: true, points: [{
    id: 1, vector: embedding, payload: { post_id: id, chunk_text: '历史数据', hide: '0' },
  }] });
  assert.equal((await search())[0].chunkText, '历史数据');
  const fallback = randomUUID();
  assert.equal(await stageMetadata(id, null, fallback, tag, '0', '## A\n第一段\n## B\n第二段'), 0);
  assert.equal((await q.count(name, { exact: true })).count, 1, '残缺历史切片不能进入新的暂存代次');

  // 先拿到旧代候选，读数据库指针前再发布新代。即使旧代只有一个切片也必须重新取第一页。
  const rawSearch = q.search.bind(q);
  let calls = 0;
  const switchGeneration = t.mock.method(q, 'search', async (...args: Parameters<typeof rawSearch>) => {
    const hits = await rawSearch(...args);
    if (++calls === 1) assert.equal(await processIndexJob(id, writer), 105);
    return hits;
  });
  try {
    assert.deepEqual((await search()).map(hit => hit.chunkText), ['v1', 'v1', 'v1']);
    assert.equal(calls, 2);
  } finally {
    switchGeneration.mock.restore();
  }
  assert.equal((await q.count(name, { exact: true })).count, 105);
  assert.equal((await search())[0].chunkText, 'v1');
  await assert.rejects(editArticle(actor, id, { content: 'rollback' }, { add: tag + ',2147483647' }));
  assert.equal(await prisma.tbCollectionPost.count({ where: { post_id: id, collection_id: group.id } }), 0);
  assert.equal((await read()).content, 'v1');
  assert.equal((await job()).state, 'completed');
  // 在正文和关联已写入之后强制失败，验证事务确实撤销全部写入。
  await assert.rejects(prisma.$transaction(async tx => {
    const { writePostUpdate } = await import('@/services/post');
    const before = await tx.tbPost.findUniqueOrThrow({ where: { id } });
    await writePostUpdate(tx, before, { content: '未提交版本' }, user.id);
    throw Error('模拟提交前崩溃');
  }), /模拟提交前崩溃/);
  assert.equal((await read()).content, 'v1');
  assert.equal((await job()).state, 'completed');
  await Promise.all(['v2', 'v3'].map(content => editArticle(actor, id, { content })));
  const versions = () => prisma.tbPostVersion.findMany({ where: { post_id: id }, orderBy: { version: 'asc' } });
  assert.deepEqual((await versions()).map(v => v.version), [1, 2, 3]);
  // 绕过应用层的行锁，确认数据库本身拒绝重复版本。
  await assert.rejects(prisma.tbPostVersion.create({
    data: { post_id: id, version: 1, content: '重复版本' },
  }), { code: 'P2002' });
  assert.equal((await getPostVersion(id, 1))?.content, 'v1');
  await assert.rejects(processIndexJob(id, { ...writer, async stage(work) {
    assert.equal(await processIndexJob(id, writer), null);
    const upsert = q.upsert.bind(q);
    let batch = 0;
    const mock = t.mock.method(q, 'upsert', async (...args: Parameters<typeof upsert>) => {
      if (++batch === 2) {
        assert.equal((await search())[0].chunkText, 'v1');
        throw Error('模拟发布前失败');
      }
      return upsert(...args);
    });
    try { return await writer.stage(work); }
    finally { mock.mock.restore(); }
  } }), /模拟发布前失败/);
  assert.equal((await search())[0].chunkText, 'v1');
  await prisma.tbPostIndexJob.update({ where: { post_id: id }, data: { state: 'processing', available_at: new Date(0) } });
  assert.equal(await processIndexJob(id, writer), 105);
  assert.equal((await search())[0].chunkText, (await read()).content);
  await editArticle(actor, id, { title: '隐藏', hide: '1' });
  assert.equal((await job()).action, 'metadata');
  assert.equal(await processIndexJob(id, indexWriter), 105);
  assert.deepEqual(await search(), []);
  await editArticle(actor, id, { title: '公开', hide: '0', seo_indexable: true });
  assert.equal(await processIndexJob(id, indexWriter), 105);
  assert.equal((await search())[0].title, '公开');
  await rollbackArticle(actor, id, 1);
  assert.equal((await versions()).length, 4);
  assert.equal((await read()).content, 'v1');
  const late = await processIndexJob(id, { ...writer, async stage(work) {
    const count = await writer.stage(work);
    await deleteArticle(actor, id);
    return count;
  } });
  assert.equal(late, null);
  assert.equal(await processIndexJob(id, writer), 0);
  assert.deepEqual(await search(), []);
  await restoreArticle(actor, id);
  assert.equal(await processIndexJob(id, writer), 105);
  assert.equal((await search())[0].chunkText, 'v1');

  // 连续崩溃耗尽预算，后续扫描只收尾，不能让另一个实例第 4 次调用模型。
  await prisma.tbPostIndexJob.update({
    where: { post_id: id }, data: { state: 'processing', attempts: 3, available_at: new Date(0) },
  });
  await assert.rejects(processIndexJob(id, { ...writer, async stage() { assert.fail('不得再次调用模型'); } }), /最大执行次数/);
  assert.equal((await job()).state, 'failed');
  assert.equal((await search())[0].chunkText, 'v1');
});
