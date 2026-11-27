import { decodePostPath, isPostPermalink, legacyPostPath } from './post-path';

/**
 * 路由配置和工具函数
 * 统一管理路由模式，避免硬编码路径判断
 */

/**
 * 路由模式定义
 */
export const RoutePatterns = {
  /** 首页 */
  HOME: '/',
  
  /** 登录页 */
  LOGIN: '/login',
  
  /** 标签列表页 */
  TAGS: '/tags',
  
  /** 标签详情页 */
  TAG_DETAIL: '/tags/[tag]',
  
  /** 归档页 */
  ARCHIVES: '/archives',
  
  /** 管理后台首页 */
  ADMIN_HOME: '/c',
  
  /** 编辑文章页 */
  EDIT_POST: /^\/c\/edit\/(new|\d+)$/,
  
  /** 用户信息页 */
  USER_INFO: '/c/user/info',
} as const;

/**
 * 路由类型
 */
export type RoutePattern = typeof RoutePatterns[keyof typeof RoutePatterns];

/**
 * 判断路径是否匹配路由模式
 * @param pathname 当前路径
 * @param pattern 路由模式（字符串或正则表达式）
 * @returns 是否匹配
 */
export function matchRoute(pathname: string, pattern: string | RegExp): boolean {
  if (typeof pattern === 'string') {
    return pathname === pattern;
  }
  return pattern.test(pathname);
}

/**
 * 判断是否为文章详情页
 * @param pathname 当前路径
 * @returns 是否为文章详情页
 */
export function isPostDetailPage(pathname: string): boolean {
  return isPostPermalink(pathname) || Boolean(legacyPostPath(decodePostPath(pathname)));
}

/**
 * 判断是否为编辑文章页
 * @param pathname 当前路径
 * @returns 是否为编辑文章页
 */
export function isEditPostPage(pathname: string): boolean {
  return matchRoute(pathname, RoutePatterns.EDIT_POST);
}

/**
 * 生成编辑文章页路径
 * @param postId 文章ID，传入 'new' 表示创建新文章
 * @returns 编辑页路径
 */
export function buildEditPostPath(postId: number | 'new'): string {
  return `/c/edit/${postId}`;
}

