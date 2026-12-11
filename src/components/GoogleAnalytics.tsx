/**
 * Google Analytics 4 客户端组件
 * 使用 gtag.js 发送客户端事件
 *
 * page_view 由本组件完全接管，不依赖 GA4 后台增强型衡量里“历史记录更改”的开关：
 * - 初始化时 gtag('config', measurementId, { send_page_view: false })，不自动发 page_view；
 * - effect 在挂载和 pathname 变化时手动发一次 page_view（带 page_path）。
 * gtag 脚本是 afterInteractive 加载，effect 首次执行时 window.gtag 可能尚未就绪，
 * 因此带重试：每 100ms 检查一次，最多 2 秒；超时（可能被拦截）则放弃，不报错。
 * 去重：用 ref 记住已发送的 pathname，同一 pathname 只发一次。
 */

'use client';

import Script from 'next/script';
import { usePathname } from 'next/navigation';
import { useEffect, useRef } from 'react';
import { isAnalyticsExcludedPath } from '@/lib/analytics-excluded-path';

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

/** 等待 window.gtag 就绪后执行回调 */
function whenGtagReady(callback: () => void): void {
  if (typeof window === 'undefined') return;
  if (window.gtag) {
    callback();
    return;
  }
  let attempts = 0;
  const timer = window.setInterval(() => {
    attempts += 1;
    if (window.gtag) {
      window.clearInterval(timer);
      callback();
    } else if (attempts >= 20) {
      // 2 秒后仍未加载（可能被拦截）：放弃，不报错
      window.clearInterval(timer);
    }
  }, 100);
}

export function GoogleAnalytics({ measurementId }: GoogleAnalyticsProps) {
  const pathname = usePathname();
  const excluded = isAnalyticsExcludedPath(pathname);
  const sentPathRef = useRef<string | null>(null);

  // 手动 page_view：挂载 + 每次 pathname 变化各发一次
  useEffect(() => {
    if (!measurementId || excluded) return;
    if (sentPathRef.current === pathname) return;
    sentPathRef.current = pathname;
    whenGtagReady(() => {
      window.gtag?.('event', 'page_view', { page_path: pathname });
    });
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
