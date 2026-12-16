/**
 * 头部导航组件
 * 基于设计稿重构，保留原有的 hover 功能
 */

"use client";

import React, { Suspense, useCallback, useMemo, useState, useEffect, useRef } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Drawer } from "antd";
import { EditOutlined, CodeOutlined, BulbOutlined, MenuOutlined } from "@ant-design/icons";
import { DocSearch } from "@docsearch/react";
import type { DocSearchHit, InternalDocSearchHit, StoredDocSearchHit } from "@docsearch/react";
import "@docsearch/css";
import HeaderUserMenu from "@/components/HeaderUserMenu";
import { headerCopy } from "@/config/site-copy/header";
import { useHeaderStyle } from "@/contexts/HeaderStyleContext";
import { useAuth } from "@/contexts/AuthContext";
import { useCurrentPost } from "@/contexts/CurrentPostContext";
import { useRouteMatch } from "@/hooks/useRouteMatch";
import { useDarkMode } from "@/hooks/useDarkMode";
import { useScrollProgress } from "@/hooks/useScrollProgress";
import { useConfig } from "@/hooks/useConfig";
import { selectStyleText } from "@/lib/site-style/copy";
import { getStyleVariantFromThemeMode } from "@/lib/site-style/variant";
import { buildEditPostPath } from "@/lib/routes";
import { GA_EVENTS, bucketQueryLength, slugFromPostPath, trackGaEvent } from "@/lib/ga-events";

// 导航菜单配置
const navItems = [
  { href: "/", labelKey: "navHome" },
  { href: "/archives", labelKey: "navArchives" },
  { href: "/collections", labelKey: "navCollections" },
  { href: "/about", labelKey: "navAbout" },
] as const;

export default function Header() {
  const pathname = usePathname();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const headerRef = useRef<HTMLElement>(null);
  const scrollBarRef = useRef<HTMLDivElement>(null);

  // 获取 Header 样式配置
  const { headerStyle } = useHeaderStyle();

  // 获取当前登录用户
  const { user } = useAuth();

  // 使用路由匹配 Hook
  const { isPostDetail } = useRouteMatch();

  // 从 Context 获取当前文章信息
  const { currentPost } = useCurrentPost();

  // 暗色模式
  const { isDark, toggleDark } = useDarkMode();
  const styleVariant = getStyleVariantFromThemeMode(isDark ? "dark" : "light");

  const handleToggleTheme = useCallback(() => {
    trackGaEvent(GA_EVENTS.THEME_TOGGLE, { theme: isDark ? 'light' : 'dark' });
    toggleDark();
  }, [isDark, toggleDark]);

  /**
   * DocSearch 搜索埋点（DocSearch 4.6.2 实测行为，见 PR #27 审查意见第 4 点）：
   * - transformItems 给每条真实搜索结果打上位置序号（__ga_position）；最近搜索/收藏
   *   不走 transformItems，没有该标记，天然不计入。
   * - 键盘回车：走自定义 navigator.navigate / navigateNewTab，上报后跳转；实测回车不产生
   *   a 标签 click，所以不会和下面的 onClick 重复计。
   * - 普通鼠标点击：不走 navigator，直接走结果链接的原生跳转；改由自定义 hitComponent
   *   在 a 标签上挂 onClick 上报（渲染与默认完全一致：裸 <a href={hit.url}>）。
   * - hit.query 由 DocSearch 填充（类型可选）；运行时若无该字段，query_length 记为 unknown。
   * - 只发 query 长度分段与命中位置，绝不发 query 原文。
   */
  const reportSearchSelect = useCallback(
    (item: { __ga_position?: number; query?: string; url_without_anchor?: string; url: string }) => {
      trackGaEvent(GA_EVENTS.SEARCH_SELECT, {
        query_length: bucketQueryLength(item.query?.length ?? 0),
        hit_position: item.__ga_position ?? 0,
        target_post: slugFromPostPath(item.url_without_anchor || item.url),
      });
    },
    [],
  );
  const transformSearchItems = useCallback(
    (items: DocSearchHit[]) =>
      items.map((item, index) => ({ ...item, __ga_position: index + 1 })),
    [],
  );
  const searchNavigator = useMemo(
    () => ({
      navigate({ itemUrl, item }: { itemUrl: string; item: InternalDocSearchHit }) {
        reportSearchSelect(
          item as unknown as { __ga_position?: number; query?: string; url_without_anchor?: string; url: string },
        );
        if (itemUrl) window.location.assign(itemUrl);
      },
      navigateNewTab({ itemUrl, item }: { itemUrl: string; item: InternalDocSearchHit }) {
        reportSearchSelect(
          item as unknown as { __ga_position?: number; query?: string; url_without_anchor?: string; url: string },
        );
        if (itemUrl) window.open(itemUrl, '_blank', 'noopener');
      },
    }),
    [reportSearchSelect],
  );
  // 鼠标点选：与默认渲染完全一致的 a 标签，只多一个上报 onClick。
  // __ga_position 缺失（最近搜索/收藏等非搜索结果）时不报。
  const searchHitComponent = useCallback(
    ({ hit, children }: { hit: InternalDocSearchHit | StoredDocSearchHit; children: React.ReactNode }) => {
      const position = (hit as unknown as { __ga_position?: number }).__ga_position;
      return (
        <a
          href={hit.url}
          onClick={() => {
            if (typeof position !== 'number') return;
            reportSearchSelect(
              hit as unknown as { __ga_position?: number; query?: string; url_without_anchor?: string; url: string },
            );
          }}
        >
          {children}
        </a>
      );
    },
    [reportSearchSelect],
  );

  // 滚动进度与 Header 透明度
  const { scrollProgress, headerOpacity } = useScrollProgress(pathname);

  const getDrawerContainer = useCallback(() => {
    if (headerStyle.static) {
      return (
        document.querySelector<HTMLElement>(".admin-light-shell") ??
        document.body
      );
    }

    return document.body;
  }, [headerStyle.static]);

  // 检查是否应该显示编辑按钮
  const shouldShowEditButton =
    isPostDetail && currentPost && user && currentPost.created_by === user.id;

  // 根据滚动进度与透明度更新 CSS 变量
  useEffect(() => {
    if (scrollBarRef.current) {
      scrollBarRef.current.style.setProperty("--percent", `${scrollProgress}%`);
    }
    if (headerRef.current) {
      headerRef.current.style.setProperty(
        "--header-opacity",
        headerOpacity.toString()
      );
    }
  }, [scrollProgress, headerOpacity]);

  // Algolia 配置
  const ALGOLIA_CONFIG_KEYS = [
    "algolia_app_id",
    "algolia_api_key",
    "algolia_index_name",
  ] as const;

  const { values: algoliaConfig } = useConfig(ALGOLIA_CONFIG_KEYS);

  const algoliaAppId = algoliaConfig.algolia_app_id;
  const algoliaApiKey = algoliaConfig.algolia_api_key;
  const algoliaIndexName = algoliaConfig.algolia_index_name;

  if (pathname === '/preview' || pathname.startsWith('/preview/')) return null;

  return (
    <>
      <header
        ref={headerRef}
        className={`header top-0 z-50 ${
          headerStyle.static
            ? "static bg-card-light dark:bg-card-dark text-text-main-light dark:text-text-main-dark"
            : "fixed backdrop-blur-md bg-card-light/80 dark:bg-card-dark/80 text-text-main-light dark:text-text-main-dark"
        }`}
        style={
          headerStyle.static
            ? undefined
            : ({
                opacity: headerOpacity < 0.1 ? 0 : Math.max(headerOpacity, 0.6),
              } as React.CSSProperties)
        }
      >
        <div className="max-w-7xl mx-auto h-full px-4 sm:px-6 lg:px-8">
          <div className="flex h-full items-center justify-between">
            {/* 左侧：Logo + 导航 */}
            <div className="flex items-center gap-6">
              {/* Logo */}
              <Link
                href="/"
                className="flex items-center gap-2 text-xl font-bold tracking-tight text-primary hover:opacity-80 transition-opacity"
              >
                <CodeOutlined className="text-2xl" />
                <span>NNNNzs</span>
              </Link>

              {/* 桌面端导航 */}
	              <nav className="hidden md:flex items-center gap-6">
	                {navItems.map((item) => {
                  const label = selectStyleText(headerCopy[item.labelKey], styleVariant);

                  const isActive = pathname === item.href;
                  return (
                    <Link
                      key={item.href}
                      href={item.href}
                      className={`h-full inline-block relative text-sm font-medium transition-colors after:absolute after:bottom-0 after:left-0 after:w-full after:h-px after:bg-text-main-light dark:after:bg-text-main-dark ${
                        isActive
                          ? "after:opacity-100 text-text-main-light dark:text-text-main-dark"
                          : "after:opacity-0 hover:after:opacity-50 text-text-muted-light dark:text-text-muted-dark hover:text-primary"
                      }`}
	                    >
	                      {label}
	                    </Link>
	                  );
	                })}

                <Link
                  href="/chat"
                  suppressHydrationWarning
                  className="group/ai flex items-center gap-1.5 px-3 py-1.5 rounded-full
                    bg-indigo-50 dark:bg-indigo-900/20
                    text-indigo-600 dark:text-indigo-400
                    text-sm font-semibold
                    hover:bg-indigo-100 dark:hover:bg-indigo-900/40
                    transition-all border border-indigo-100 dark:border-indigo-800/50"
                >
                  <BulbOutlined className="text-[18px] group-hover/ai:animate-pulse" />
                  {selectStyleText(headerCopy.navChat, styleVariant)}
                </Link>

                {/* 编辑按钮 - 仅在当前用户是文章创建人时显示 */}
                {shouldShowEditButton && currentPost && (
                  <Link
                    href={buildEditPostPath(currentPost.id)}
                    className="flex items-center gap-1 text-sm font-medium text-text-muted-light dark:text-text-muted-dark hover:text-primary transition-colors"
	                  >
	                    <EditOutlined />
	                    {selectStyleText(headerCopy.editPost, styleVariant)}
	                  </Link>
	                )}
              </nav>
            </div>

            {/* 右侧：搜索 + 主题 + 用户 */}
            <div className="flex items-center gap-3">
              {/* 搜索框 */}
              {algoliaAppId && algoliaApiKey && (
                <div className="hidden md:block">
                  <DocSearch
                    appId={algoliaAppId}
                    apiKey={algoliaApiKey}
                    indexName={algoliaIndexName}
                    transformItems={transformSearchItems}
                    navigator={searchNavigator}
                    hitComponent={searchHitComponent}
	                    translations={{
	                      button: {
	                        buttonText: selectStyleText(headerCopy.searchButton, styleVariant),
	                        buttonAriaLabel: selectStyleText(headerCopy.searchAriaLabel, styleVariant),
	                      },
	                    }}
	                  />
                </div>
              )}

              {/* GitHub */}
              <a
                href="https://github.com/NNNNzs/react.nnnnzs.cn"
                target="_blank"
                rel="noopener noreferrer"
                className="p-2 rounded-full text-text-muted-light dark:text-text-muted-dark hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-text-main-light dark:hover:text-text-main-dark transition-colors"
                aria-label="GitHub"
              >
                <svg viewBox="0 0 24 24" className="w-[18px] h-[18px] fill-current">
                  <path d="M12 0C5.374 0 0 5.373 0 12c0 5.302 3.438 9.8 8.207 11.387.599.111.793-.261.793-.577v-2.234c-3.338.726-4.033-1.416-4.033-1.416-.546-1.387-1.333-1.756-1.333-1.756-1.089-.745.083-.729.083-.729 1.205.084 1.839 1.237 1.839 1.237 1.07 1.834 2.807 1.304 3.492.997.107-.775.418-1.305.762-1.604-2.665-.305-5.467-1.334-5.467-5.931 0-1.311.469-2.381 1.236-3.221-.124-.303-.535-1.524.117-3.176 0 0 1.008-.322 3.301 1.23A11.509 11.509 0 0112 5.803c1.02.005 2.047.138 3.006.404 2.291-1.552 3.297-1.23 3.297-1.23.653 1.653.242 2.874.118 3.176.77.84 1.235 1.911 1.235 3.221 0 4.609-2.807 5.624-5.479 5.921.43.372.823 1.102.823 2.222v3.293c0 .319.192.694.801.576C20.566 21.797 24 17.3 24 12c0-6.627-5.373-12-12-12z"/>
                </svg>
              </a>

              {/* 暗色模式切换 - 赛博朋克风格 */}
	              <button
	                onClick={handleToggleTheme}
	                className="relative p-2 rounded-full text-text-muted-light dark:text-text-muted-dark hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-text-main-light dark:hover:text-text-main-dark transition-colors focus:outline-none"
	                aria-label={selectStyleText(headerCopy.themeToggleAriaLabel, styleVariant)}
	              >
                {/* 太阳 */}
                <svg
                  viewBox="0 0 24 24"
                  className={`w-[18px] h-[18px] transition-all duration-300 ${isDark ? "rotate-90 scale-0 opacity-0 absolute" : "rotate-0 scale-100 opacity-100"}`}
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <circle cx="12" cy="12" r="5" />
                  <line x1="12" y1="1" x2="12" y2="3" />
                  <line x1="12" y1="21" x2="12" y2="23" />
                  <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
                  <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
                  <line x1="1" y1="12" x2="3" y2="12" />
                  <line x1="21" y1="12" x2="23" y2="12" />
                  <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
                  <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
                </svg>
                {/* 月亮 */}
                <svg
                  viewBox="0 0 24 24"
                  className={`w-[18px] h-[18px] transition-all duration-300 drop-shadow-[0_0_6px_rgba(167,139,250,0.6)] ${isDark ? "rotate-0 scale-100 opacity-100" : "-rotate-90 scale-0 opacity-0 absolute"}`}
                  fill="none"
                  stroke="#a78bfa"
                  strokeWidth="2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z" />
                </svg>
              </button>

              {/* 用户信息 */}
              <Suspense fallback={<div className="w-20 h-8" />}>
                <HeaderUserMenu />
              </Suspense>

              {/* 移动端菜单按钮 */}
              <button
                className="md:hidden p-2 rounded-md text-text-muted-light dark:text-text-muted-dark hover:bg-slate-100 dark:hover:bg-slate-800 focus:outline-none"
                onClick={() => setDrawerOpen(true)}
                aria-label="打开主菜单"
              >
                <MenuOutlined />
              </button>
            </div>
          </div>
        </div>

        {/* 滚动进度条 */}
        <div
          ref={scrollBarRef}
          className="absolute bottom-0 h-px bg-slate-500"
          style={{
            width: `${scrollProgress}%`,
          }}
        ></div>
      </header>

      {/* 移动端抽屉菜单 */}
	      <Drawer
	        title={selectStyleText(headerCopy.drawerTitle, styleVariant)}
	        placement="right"
        onClose={() => setDrawerOpen(false)}
        open={drawerOpen}
        getContainer={getDrawerContainer}
        rootStyle={headerStyle.static ? { position: "absolute" } : undefined}
        className="md:hidden"
      >
        <div className="flex flex-col space-y-4">
	          {/* 导航项 */}
	          {navItems.map((item) => {
              const label = selectStyleText(headerCopy[item.labelKey], styleVariant);

	            return (
	              <Link
                key={item.href}
                href={item.href}
                className="text-text-main-light dark:text-text-main-dark mb-2"
                onClick={() => setDrawerOpen(false)}
	              >
	                {label}
	              </Link>
	            );
	          })}

          <div className="border-t border-slate-200 pt-4 dark:border-slate-700">
            <Link
              href="/chat"
              className="text-text-main-light dark:text-text-main-dark"
              onClick={() => setDrawerOpen(false)}
            >
              {selectStyleText(headerCopy.navChat, styleVariant)} · AI 工具
            </Link>
          </div>

          {/* 编辑按钮 - 在移动端抽屉中显示 */}
          {shouldShowEditButton && currentPost && (
            <Link
              href={buildEditPostPath(currentPost.id)}
              className="text-text-main-light dark:text-text-main-dark mb-2 flex items-center gap-2"
              onClick={() => setDrawerOpen(false)}
	            >
	              <EditOutlined />
	              {selectStyleText(headerCopy.editPost, styleVariant)}
	            </Link>
	          )}

          {/* 暗色模式切换 - 在抽屉中也添加 */}
          <button
            onClick={() => {
              handleToggleTheme();
              setDrawerOpen(false);
            }}
            className="text-left text-text-main-light dark:text-text-main-dark mb-2 flex items-center gap-2"
          >
            {isDark ? (
              <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="5" /><line x1="12" y1="1" x2="12" y2="3" /><line x1="12" y1="21" x2="12" y2="23" /><line x1="4.22" y1="4.22" x2="5.64" y2="5.64" /><line x1="18.36" y1="18.36" x2="19.78" y2="19.78" /><line x1="1" y1="12" x2="3" y2="12" /><line x1="21" y1="12" x2="23" y2="12" /><line x1="4.22" y1="19.78" x2="5.64" y2="18.36" /><line x1="18.36" y1="5.64" x2="19.78" y2="4.22" /></svg>
            ) : (
              <svg viewBox="0 0 24 24" className="w-4 h-4" fill="none" stroke="#a78bfa" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12.79A9 9 0 1111.21 3 7 7 0 0021 12.79z" /></svg>
            )}
	            {isDark
	              ? selectStyleText(headerCopy.switchToDay, styleVariant)
	              : selectStyleText(headerCopy.switchToNight, styleVariant)}
	          </button>
        </div>
      </Drawer>
    </>
  );
}
