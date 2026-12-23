/**
 * 带 GA4 点击埋点的链接（客户端组件）。
 * 供服务端组件里的链接使用：相关推荐、合集文章索引、标签墙、分类页、归档列表、合集展示。
 * 点击时先同步把事件推入 dataLayer（gtag 用 sendBeacon 发送，导航不会丢事件），再由 Link 正常跳转。
 */

'use client';

import Link from 'next/link';
import type { ReactNode } from 'react';
import { trackGaEvent, type GaEventName, type GaEventParams } from '@/lib/ga-events';

interface TrackedLinkProps {
  href: string;
  eventName: GaEventName;
  eventParams: GaEventParams;
  className?: string;
  prefetch?: boolean;
  children: ReactNode;
}

export default function TrackedLink({
  href,
  eventName,
  eventParams,
  className,
  prefetch,
  children,
}: TrackedLinkProps) {
  return (
    <Link
      href={href}
      className={className}
      prefetch={prefetch}
      onNavigate={() => {
        if (href.startsWith('/post/')) window.scrollTo(0, 0);
      }}
      onClick={() => trackGaEvent(eventName, eventParams)}
    >
      {children}
    </Link>
  );
}
