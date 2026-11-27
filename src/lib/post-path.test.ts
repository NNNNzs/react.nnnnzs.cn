import assert from 'node:assert/strict';
import test from 'node:test';
import { decodePostPath, getPostPublicPath, isPostSlug, legacyPostPath, resolvePostPath, splitPostPath } from './post-path';
import { numberedPostSlug, suggestPostSlug } from './post-slug';

test('文章短链接使用稳定的无声调拼音与 ASCII 技术词', () => {
  assert.equal(suggestPostSlug('Next.js 缓存实践'), 'nextjs-huan-cun-shi-jian');
  assert.equal(suggestPostSlug('博客迁移'), 'bo-ke-qian-yi');
  assert.equal(suggestPostSlug('🚀 2026'), 'article');
  assert.equal(numberedPostSlug('a'.repeat(60), 128), `${'a'.repeat(56)}-128`);
  assert.equal(isPostSlug('nextjs-cache'), true);
  for (const invalid of ['2026', 'A-b', '-a', 'a--b', 'a/b', 'a'.repeat(61)]) {
    assert.equal(isPostSlug(invalid), false, invalid);
  }
});

test('旧地址只解码一层，保留标题中的斜杠、百分号与大小写', () => {
  const stem = '/2026/11/27/';
  const raw = '中文%2F-100%';
  const escaped = encodeURIComponent(raw);
  assert.equal(legacyPostPath(splitPostPath(stem + raw)), stem + escaped);
  assert.equal(legacyPostPath(decodePostPath(stem + escaped)), stem + escaped);
  assert.equal(resolvePostPath(decodePostPath(stem + 'a%2Fb')), stem + 'a%2Fb');
  assert.equal(resolvePostPath(decodePostPath(stem + 'a/b')), null);
  assert.equal(resolvePostPath(decodePostPath(stem + '%zz')), null);
  assert.notEqual(resolvePostPath(decodePostPath(stem + 'Post')), resolvePostPath(decodePostPath(stem + 'post')));
  assert.equal(getPostPublicPath({ path: stem + raw, slug: null }), stem + raw);
  assert.equal(getPostPublicPath({ path: stem + raw, slug: 'new-article' }), '/post/new-article');
  assert.equal(resolvePostPath(['post', 'nextjs-cache']), '/post/nextjs-cache');
});
