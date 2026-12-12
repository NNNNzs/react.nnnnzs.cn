import test from 'node:test';
import assert from 'node:assert/strict';
import { postEmbeddingAction, mergeEmbeddingActions, syncEmbedding } from './post-impact';

const post = { title: '标题', hide: '1', content: '原正文', is_delete: 0, rag_status: 'completed', seo_indexable: false, visitors: 1 };

test('公开与改名仅同步元数据，SEO、浏览量和回收站修改不触发重建', () => {
  assert.equal(postEmbeddingAction(post, { ...post, hide: '0' }), 'metadata');
  assert.equal(postEmbeddingAction(post, { ...post, title: '新标题' }), 'metadata');
  const unrelated = { ...post, seo_indexable: true, visitors: 2 };
  assert.equal(postEmbeddingAction(post, unrelated), null);
  assert.equal(postEmbeddingAction(post, { ...post, is_delete: 1, content: '修改' }), null);
});

test('正文优先，未完成任务不可降级', () => {
  assert.equal(postEmbeddingAction(post, { ...post, title: '新标题', content: '新正文' }), 'rebuild');
  assert.equal(postEmbeddingAction({ ...post, rag_status: 'failed' }, { ...post, hide: '0' }), 'rebuild');
  assert.equal(mergeEmbeddingActions(undefined, 'metadata'), 'rebuild');
  assert.equal(mergeEmbeddingActions('metadata', 'rebuild'), 'rebuild');
  assert.equal(mergeEmbeddingActions('metadata', 'metadata'), 'metadata');
});

test('存在向量时跳过模型，缺失时重建，查询错误交给队列重试', async () => {
  let calls = 0;
  const rebuild = async () => ++calls;
  await syncEmbedding('metadata', async () => true, rebuild);
  assert.equal(calls, 0);
  await syncEmbedding('metadata', async () => false, rebuild);
  assert.equal(calls, 1);
  await assert.rejects(syncEmbedding('metadata', async () => { throw Error('查询失败'); }, rebuild));
  assert.equal(calls, 1);
});
