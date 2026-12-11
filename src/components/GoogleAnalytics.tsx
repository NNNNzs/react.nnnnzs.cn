/**
 * Google Analytics 4 客户端组件
 * 使用 gtag.js 发送客户端事件
 *
 * page_view 由本组件完全接管：
 * - 初始化时 gtag('config', measurementId, { send_page_view: false })，不自动发 page_view；
 * - effect 在挂载和 pathname 变化时手动发一次 page_view（带 page_path），
 *   与 view_article 等事件共用 src/lib/ga-events.ts 的 gtag 就绪队列。
 * 注意：send_page_view: false 关不掉增强型衡量里的历史记录监听，
 * 还须在 GA4 后台关闭数据流“Page changes based on browser history events”
 * 选项（见 plan.md 发布清单），否则 SPA 切页会记两次。
 * 去重：同一导航内 effect 重复执行只发一次；切页/卸载时取消未执行的
 * 重试回调，并允许之后再次访问同一路径时重新发送（回访要计一次）。
 */

'use client';

import Script from 'next/script';
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { isAnalyticsExcludedPath } from '@/lib/analytics-excluded-path';
import { sendPageView } from '@/lib/ga-events';

declare global {
  interface Window {
    gtag?: (
      command: 'event' | 'config' | 'js',
      target: string | Date,
      params?: Record<string, unknown>
    ) => void;
  }
}

interface GoogleAnalyticsProps {
  measurementId: string;
}

export function GoogleAnalytics({ measurementId }: GoogleAnalyticsProps) {
  const pathname = usePathname();
  const excluded = isAnalyticsExcludedPath(pathname);
  // 本次导航已排期发送 page_view 的路径（防同一导航内 effect 重复执行）
  const scheduledPathRef = useRef<string | null>(null);

  // 手动 page_view：挂载 + 每次 pathname 变化各发一次
  useEffect(() => {
    if (!measurementId || excluded) return;
    if (scheduledPathRef.current === pathname) return;
    scheduledPathRef.current = pathname;
    const cancel = sendPageView(pathname);
    return () => {
      // 切页/卸载时取消未执行的重试，避免给旧路径补发；
      // 同时清掉排期记录，之后再次访问同一路径时重新发送（回访要计一次）
      cancel();
      if (scheduledPathRef.current === pathname) scheduledPathRef.current = null;
    };
  }, [pathname, measurementId, excluded]);

  if (excluded) return null;
  if (!measurementId) return null;

  return (
    <>
      <Script
        src={`https://www.googletagmanager.com/gtag/js?id=${measurementId}`}
        strategy="afterInteractive"
      />
      <Script id="google-analytics" strategy="afterInteractive">
        {`
          window.dataLayer = window.dataLayer || [];
          function gtag(){dataLayer.push(arguments);}
          gtag('js', new Date());
          gtag('config', '${measurementId}', { send_page_view: false });
        `}
      </Script>
    </>
  );
}
