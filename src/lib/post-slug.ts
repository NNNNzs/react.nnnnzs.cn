import { pinyin } from 'pinyin-pro';
import { isPostSlug, POST_SLUG_MAX_LENGTH } from './post-path';

export function suggestPostSlug(title: string): string {
  const normalizedTitle = title.normalize('NFKC').replace(/\b([a-z0-9]+)\.js\b/gi, '$1js');
  const ascii = pinyin(normalizedTitle, { toneType: 'none', type: 'array', nonZh: 'consecutive', v: true }).join('-');
  const slug = ascii.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  const truncated = slug.slice(0, POST_SLUG_MAX_LENGTH).replace(/-+$/, '');
  return isPostSlug(truncated) ? truncated : 'article';
}

export function numberedPostSlug(base: string, index: number): string {
  if (index === 1) return base;
  const suffix = `-${index}`;
  return `${base.slice(0, POST_SLUG_MAX_LENGTH - suffix.length).replace(/-+$/, '')}${suffix}`;
}
