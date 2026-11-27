export const POST_PATH_PREFIX = '/post/';
export const POST_SLUG_MAX_LENGTH = 60;
export const POST_SLUG_ERROR = '链接名称须为 60 字符以内的小写字母、数字和连字符，且不能为纯数字';

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function isPostSlug(slug: string): boolean {
  return slug.length <= POST_SLUG_MAX_LENGTH && SLUG_PATTERN.test(slug) && !/^\d+$/.test(slug);
}

export function postPath(slug: string): string {
  return `${POST_PATH_PREFIX}${slug}`;
}

export function getPostPublicPath(post: { path: string; slug?: string | null }): string {
  return post.slug ? postPath(post.slug) : post.path;
}

export function getLegacyPostPaths(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((path): path is string => typeof path === 'string') : [];
}

export function isPostPermalink(path: string): boolean {
  return path.startsWith(POST_PATH_PREFIX) && isPostSlug(path.slice(POST_PATH_PREFIX.length));
}

export function splitPostPath(path: string): string[] {
  return path.startsWith('/') ? path.slice(1).replace(/\/$/, '').split('/') : [];
}

export function decodePostPath(path: string): string[] {
  try {
    return splitPostPath(path).map((segment) => decodeURIComponent(segment));
  } catch {
    return [];
  }
}

/** 传入已解码的段。先划分段，才可区分标题中的斜杠和路径分隔符。 */
export function legacyPostPath(segments: readonly string[]): string | null {
  if (segments.length !== 4) return null;
  const [year, month, day, title] = segments;
  if (!/^\d{4}$/.test(year) || !/^\d{2}$/.test(month) || !/^\d{2}$/.test(day)) return null;
  if (!title || title === '.' || title === '..') return null;

  try {
    return `/${year}/${month}/${day}/${encodeURIComponent(title)}`;
  } catch {
    return null;
  }
}

export function resolvePostPath(segments: readonly string[]): string | null {
  if (segments.length === 2 && segments[0] === 'post' && isPostSlug(segments[1])) {
    return postPath(segments[1]);
  }
  return legacyPostPath(segments);
}
