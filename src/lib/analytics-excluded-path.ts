/**
 * 第三方统计（GA4 / 百度统计 / GTM / AdSense）的排除路径。
 * GoogleAnalytics 与 SiteThirdParties 共用：命中时不加载任何统计脚本。
 * 注意：/c、/create 只排除精确路径本身，子路径由前缀规则覆盖。
 */

/** 排除的精确路径 */
const EXCLUDED_EXACT_PATHS = new Set([
  '/preview', // 草稿预览
  '/c', // 后台总览
  '/create', // 写作台
  '/login',
  '/authorize',
  '/bind-wechat',
  '/notifications',
]);

/** 排除的前缀（覆盖其下所有子路径） */
const EXCLUDED_PATH_PREFIXES = ['/c/', '/create/'];

export function isAnalyticsExcludedPath(pathname: string | null | undefined): boolean {
  if (!pathname) return false;
  if (EXCLUDED_EXACT_PATHS.has(pathname)) return true;
  return EXCLUDED_PATH_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}
