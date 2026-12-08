import test from 'node:test';
import assert from 'node:assert/strict';
import {
  escapeXml,
  normalizeBlogCardTheme,
  parseBlogCardLimit,
  renderBlogCardSvg,
  truncateSingleLineText,
  type BlogCardPost,
} from './readme-blog-card';

const post: BlogCardPost = {
  path: '/2026/12/07/sample',
  slug: 'sample-post',
  title: 'A & <B> "quoted"',
  category: '技术 & 设计',
  date: new Date('2026-12-06T16:00:00.000Z'),
};

const secondPost: BlogCardPost = {
  path: '/2026/12/05/second',
  slug: 'second-post',
  title: '第二篇文章',
  category: '生活',
  date: new Date('2026-12-05T02:00:00.000Z'),
};

const thirdPost: BlogCardPost = {
  path: '/2026/12/01/third',
  slug: 'third-post',
  title: '第三篇',
  category: null,
  date: new Date('2026-12-01T02:00:00.000Z'),
};

test('theme selection accepts light and dark and defaults invalid values to light', () => {
  assert.equal(normalizeBlogCardTheme('light'), 'light');
  assert.equal(normalizeBlogCardTheme('dark'), 'dark');
  assert.equal(normalizeBlogCardTheme(null), 'light');
  assert.equal(normalizeBlogCardTheme('system'), 'light');
});

test('limit defaults to 3 and only accepts integers from 1 to 3', () => {
  assert.equal(parseBlogCardLimit(null), 3);
  assert.equal(parseBlogCardLimit('1'), 1);
  assert.equal(parseBlogCardLimit('2'), 2);
  assert.equal(parseBlogCardLimit('3'), 3);
  assert.equal(parseBlogCardLimit('0'), 3);
  assert.equal(parseBlogCardLimit('4'), 3);
  assert.equal(parseBlogCardLimit('2.5'), 3);
  assert.equal(parseBlogCardLimit('abc'), 3);
});

test('dynamic text is escaped and article URL uses the canonical internal permalink', () => {
  const svg = renderBlogCardSvg([post], 'light');

  assert.match(svg, /A &amp; &lt;B&gt; &quot;quoted&quot;/);
  assert.match(svg, /技术 &amp; 设计/);
  assert.doesNotMatch(svg, /A & <B>/);
  assert.match(svg, /href="https:\/\/www\.nnnnzs\.cn\/post\/sample-post"/);
  assert.match(svg, /2026\.12\.07/);
});

test('renders up to three posts in order and links the footer to the blog home page', () => {
  const svg = renderBlogCardSvg([post, secondPost, thirdPost], 'dark');

  const firstIndex = svg.indexOf('sample-post');
  const secondIndex = svg.indexOf('second-post');
  const thirdIndex = svg.indexOf('third-post');
  assert.ok(firstIndex >= 0 && secondIndex > firstIndex && thirdIndex > secondIndex);
  assert.match(svg, /href="https:\/\/www\.nnnnzs\.cn"/);
  assert.match(svg, /www\.nnnnzs\.cn · 查看全部文章/);
});

test('extra posts beyond three are not rendered', () => {
  const fourthPost: BlogCardPost = {
    path: '/2026/11/01/fourth',
    slug: 'fourth-post',
    title: '第四篇不该出现',
    category: null,
    date: new Date('2026-11-01T02:00:00.000Z'),
  };
  const svg = renderBlogCardSvg([post, secondPost, thirdPost, fourthPost], 'light');

  assert.doesNotMatch(svg, /fourth-post/);
  assert.doesNotMatch(svg, /第四篇不该出现/);
});

test('light and dark themes retain identical dimensions with different colors', () => {
  const light = renderBlogCardSvg([post], 'light');
  const dark = renderBlogCardSvg([post], 'dark');

  assert.match(light, /width="720" height="340" viewBox="0 0 720 340"/);
  assert.match(dark, /width="720" height="340" viewBox="0 0 720 340"/);
  assert.match(light, /#f8fafc/);
  assert.match(dark, /#101827/);
  assert.notEqual(light, dark);
});

test('card size stays fixed when fewer than three posts are available', () => {
  const one = renderBlogCardSvg([post], 'light');
  const two = renderBlogCardSvg([post, secondPost], 'light');

  assert.match(one, /width="720" height="340"/);
  assert.match(two, /width="720" height="340"/);
});

test('long CJK titles are truncated on one line with an ellipsis', () => {
  const longTitle = '这是一个非常非常长的中文文章标题用来验证单行截断逻辑是否正确处理双宽字符';
  const truncated = truncateSingleLineText(longTitle, 20);

  assert.ok(truncated.endsWith('…'));
  assert.ok(truncated.length < longTitle.length);
  assert.equal(truncateSingleLineText('短标题', 20), '短标题');

  const svg = renderBlogCardSvg([{ ...post, title: longTitle, category: null }], 'light');
  const visibleTitle = svg.match(/font-weight="600">([^<]*)<\/text>/)?.[1] ?? '';
  assert.ok(visibleTitle.endsWith('…'));
  assert.ok(visibleTitle.length < longTitle.length);
});

test('empty result renders a visible fallback message and only the footer link', () => {
  const svg = renderBlogCardSvg([], 'light');

  assert.match(svg, /^<svg\b/);
  assert.match(svg, /暂无公开文章，新文章发布后将自动显示/);
  assert.doesNotMatch(svg, /\/post\//);
  assert.match(svg, /href="https:\/\/www\.nnnnzs\.cn"/);
});

test('invalid database paths cannot turn an article row into an external URL', () => {
  const svg = renderBlogCardSvg(
    [{ ...post, slug: null, path: '//attacker.example/post' }],
    'light',
  );

  assert.doesNotMatch(svg, /attacker\.example/);
  assert.equal(escapeXml("<&>\"'"), '&lt;&amp;&gt;&quot;&apos;');
  assert.equal(escapeXml('before\u0000after'), 'beforeafter');
});
