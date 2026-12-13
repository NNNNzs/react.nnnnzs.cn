import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeTags, postChanges } from './changes';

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

test('HTTP 数组和 MCP 逗号标签按项去空，同时保留原有顺序和标签内部空格', () => {
  const tags = [' AI ', ' ', '', ' Vue 3 ', ' TypeScript '];
  assert.equal(normalizeTags(tags), 'AI,Vue 3,TypeScript');
  assert.equal(normalizeTags(tags.join(',')), 'AI,Vue 3,TypeScript');
  assert.equal(normalizeTags([' ', '']), null);
  assert.equal(normalizeTags(' , , '), null);
  const edit = (data: { tags?: string | null }) =>
    postChanges({ content: '原文', hide: '0', date: null }, data, new Date(), () => '').updateData;
  assert.equal(edit({ tags: null }).tags, null);
  assert.ok(!Object.hasOwn(edit({}), 'tags'));
});
