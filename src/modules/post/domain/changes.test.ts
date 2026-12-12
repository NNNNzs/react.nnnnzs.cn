import test from 'node:test';
import assert from 'node:assert/strict';
import { postChanges } from './changes';

test('隐藏优先，重新公开不擅自开放收录；空标签清空且同正文不重复记版本', () => {
  const now = new Date();
  const before = { content: '原文', hide: '0', date: null };
  const result = postChanges(before, {
    content: '原文', hide: '1', seo_indexable: true, tags: [], cover: '',
  }, now, () => '默认封面');
  assert.deepEqual(result.updateData, {
    updated: now, content: '原文', hide: '1', seo_indexable: false, tags: null, cover: '默认封面',
  });
  assert.equal(result.hasContentUpdate, false);
  const restored = postChanges({ ...before, hide: '1' }, { hide: '0' }, now, () => '');
  assert.ok(!Object.hasOwn(restored.updateData, 'seo_indexable'));
});
