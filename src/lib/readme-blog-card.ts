import { getPostPublicPath } from '@/lib/post-path';

export type BlogCardTheme = 'light' | 'dark';

export interface BlogCardPost {
  path: string;
  slug: string | null;
  title: string | null;
  category: string | null;
  date: Date | null;
}

interface BlogCardPalette {
  background: string;
  border: string;
  foreground: string;
  muted: string;
  accent: string;
  glow: string;
}

const SITE_URL = 'https://www.nnnnzs.cn';
const PALETTES: Record<BlogCardTheme, BlogCardPalette> = {
  light: {
    background: '#f8fafc',
    border: '#dbe4ef',
    foreground: '#172033',
    muted: '#52627a',
    accent: '#2563eb',
    glow: '#dbeafe',
  },
  dark: {
    background: '#101827',
    border: '#26364d',
    foreground: '#f1f5f9',
    muted: '#a9b8cc',
    accent: '#7dd3fc',
    glow: '#123b59',
  },
};

const ROW_BASELINE = 137;
const ROW_GAP = 56;
const ROW_START_X = 50;
const ROW_TITLE_END_X = 574;
const DATE_END_X = 680;
const TITLE_FONT_SIZE = 16;

export function normalizeBlogCardTheme(theme: string | null | undefined): BlogCardTheme {
  return theme === 'dark' ? 'dark' : 'light';
}

export function parseBlogCardLimit(value: string | null): number {
  if (value === null || !/^\d+$/.test(value)) return 3;
  const limit = Number(value);
  return Number.isInteger(limit) && limit >= 1 && limit <= 3 ? limit : 3;
}

export function escapeXml(value: string): string {
  const validXmlCharacters = Array.from(value).filter((character) => {
    const codePoint = character.codePointAt(0) ?? 0;
    return codePoint === 0x9 || codePoint === 0xa || codePoint === 0xd
      || (codePoint >= 0x20 && codePoint <= 0xd7ff)
      || (codePoint >= 0xe000 && codePoint <= 0xfffd)
      || (codePoint >= 0x10000 && codePoint <= 0x10ffff);
  }).join('');

  return validXmlCharacters.replace(/[&<>"']/g, (character) => {
    switch (character) {
      case '&': return '&amp;';
      case '<': return '&lt;';
      case '>': return '&gt;';
      case '"': return '&quot;';
      case "'": return '&apos;';
      default: return character;
    }
  });
}

function measureCharacter(character: string): number {
  return /[\u1100-\u11ff\u2e80-\ua4cf\uac00-\ud7af\uf900-\ufaff\u{1f300}-\u{1faff}\u{20000}-\u{3ffff}]/u.test(character)
    ? 1
    : 0.55;
}

function measureText(value: string): number {
  return Array.from(value).reduce((width, character) => width + measureCharacter(character), 0);
}

/** Truncate one-line text by approximate rendered width, counting CJK characters as double width. */
export function truncateSingleLineText(value: string, maxWidthUnits: number): string {
  const text = value.trim();
  if (!text || maxWidthUnits <= 0) return '';
  if (measureText(text) <= maxWidthUnits) return text;

  const ellipsis = '…';
  const contentWidth = Math.max(0, maxWidthUnits - measureCharacter(ellipsis));
  let result = '';
  let width = 0;

  for (const character of Array.from(text)) {
    const characterWidth = measureCharacter(character);
    if (width + characterWidth > contentWidth) break;
    result += character;
    width += characterWidth;
  }

  return `${result.trimEnd()}${ellipsis}`;
}

function formatPostDate(date: Date | null): string {
  if (!date || Number.isNaN(date.getTime())) return '发布日期待补充';

  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.find((item) => item.type === type)?.value ?? '';
  return `${part('year')}.${part('month')}.${part('day')}`;
}

function getSafeArticleUrl(post: BlogCardPost): string | null {
  const path = getPostPublicPath(post);
  if (!path.startsWith('/') || path.startsWith('//') || path.includes('\\')) return null;

  try {
    const target = new URL(path, SITE_URL);
    return target.origin === SITE_URL ? target.toString() : null;
  } catch {
    return null;
  }
}

function renderArticleRow(post: BlogCardPost, index: number, palette: BlogCardPalette): string {
  const baseline = ROW_BASELINE + ROW_GAP * index;
  const title = post.title?.trim() || '未命名文章';
  const category = post.category?.trim() || '';
  const categoryText = category ? truncateSingleLineText(category, 9) : '';
  const categoryWidth = categoryText ? Math.ceil(measureText(categoryText) * 11 + 20) : 0;
  const categoryMarkup = categoryText
    ? `<rect x="${ROW_START_X}" y="${baseline - 19}" width="${categoryWidth}" height="25" rx="12.5" fill="${palette.glow}"/><text x="${ROW_START_X + categoryWidth / 2}" y="${baseline - 2}" text-anchor="middle" fill="${palette.accent}" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif" font-size="11" font-weight="600">${escapeXml(categoryText)}</text>`
    : '';
  const titleX = categoryText ? ROW_START_X + categoryWidth + 12 : ROW_START_X;
  const titleMaxWidth = Math.max(1, (ROW_TITLE_END_X - titleX) / TITLE_FONT_SIZE);
  const titleText = truncateSingleLineText(title, titleMaxWidth);
  const href = getSafeArticleUrl(post);
  const content = `<circle cx="32" cy="${baseline - 5}" r="3" fill="${palette.accent}"/>${categoryMarkup}<text x="${titleX}" y="${baseline}" fill="${palette.foreground}" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif" font-size="${TITLE_FONT_SIZE}" font-weight="600">${escapeXml(titleText)}</text><text x="${DATE_END_X}" y="${baseline - 1}" text-anchor="end" fill="${palette.muted}" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif" font-size="12">${escapeXml(formatPostDate(post.date))}</text>`;

  return `<g>${href ? `<a href="${escapeXml(href)}" xlink:href="${escapeXml(href)}" aria-label="打开文章：${escapeXml(title)}">${content}</a>` : content}<path d="M32 ${baseline + 18}H688" stroke="${palette.border}" stroke-width="1" opacity=".72"/></g>`;
}

/** Render a fixed-size self-contained SVG card for the most recent public posts. */
export function renderBlogCardSvg(posts: readonly BlogCardPost[], theme: BlogCardTheme): string {
  const palette = PALETTES[theme];
  const visiblePosts = posts.slice(0, 3);
  const description = visiblePosts.length
    ? visiblePosts.map((post) => post.title?.trim() || '未命名文章').join(' · ')
    : '暂无公开文章，新文章发布后将自动显示';
  const rows = visiblePosts.map((post, index) => renderArticleRow(post, index, palette)).join('\n  ');
  const emptyState = visiblePosts.length === 0
    ? `<text x="${ROW_START_X}" y="${ROW_BASELINE}" fill="${palette.muted}" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif" font-size="15">暂无公开文章，新文章发布后将自动显示</text>`
    : '';

  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="720" height="340" viewBox="0 0 720 340" role="img" aria-labelledby="title description">
  <title id="title">NNNNzs 博客最近文章</title>
  <desc id="description">${escapeXml(description)}</desc>
  <defs>
    <linearGradient id="surface" x1="0" y1="0" x2="1" y2="1"><stop stop-color="${palette.background}"/><stop offset="1" stop-color="${palette.glow}"/></linearGradient>
  </defs>
  <rect x="1" y="1" width="718" height="338" rx="20" fill="url(#surface)" stroke="${palette.border}" stroke-width="2"/>
  <circle cx="654" cy="48" r="72" fill="${palette.glow}" opacity=".65"/>
  <path d="M37 39h26" stroke="${palette.accent}" stroke-width="4" stroke-linecap="round"/>
  <text x="74" y="45" fill="${palette.accent}" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif" font-size="13" font-weight="700" letter-spacing="2">NNNNzs · BLOG</text>
  <text x="37" y="81" fill="${palette.muted}" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif" font-size="14">最近写了什么</text>
  ${rows}${emptyState}
  <path d="M32 296H688" stroke="${palette.border}" stroke-width="1"/>
  <a href="${SITE_URL}" xlink:href="${SITE_URL}" aria-label="查看全部文章"><text x="37" y="321" fill="${palette.accent}" font-family="-apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif" font-size="13" font-weight="600">www.nnnnzs.cn · 查看全部文章 ↗</text></a>
</svg>`;
}
