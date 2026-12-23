'use client';

import React, { useCallback } from 'react';
import { useRouter } from 'next/navigation';
import HomePageClient, { HOME_LOAD_MORE_SCROLL_CACHE_KEY } from '@/components/HomePageClient';
import type { Post } from '@/types';
import type { BookshelfCollection } from '@/components/cyberpunk/furniture/types';
import { GA_EVENTS, trackGaEvent } from '@/lib/ga-events';

interface HomePageContainerProps {
  posts: Post[];
  total: number;
  currentPageNum: number;
  collections: BookshelfCollection[];
}

/**
 * 首页容器组件
 * 负责处理加载更多的逻辑，通过更新 URL 参数触发服务端重新渲染
 */
export default function HomePageContainer({
  posts,
  total,
  currentPageNum,
  collections,
}: HomePageContainerProps) {
  const router = useRouter();

  /**
   * 加载更多
   * 通过更新 URL 的 pageNum 参数，触发服务端重新渲染
   */
  const handleLoadMore = useCallback((trigger: 'click' | 'auto') => {
    const nextPageNum = currentPageNum + 1;
    if (trigger === 'click') {
      trackGaEvent(GA_EVENTS.LOAD_MORE_CLICK, {
        page_num: nextPageNum,
        loaded_count: posts.length,
      });
    }
    const params = new URLSearchParams(window.location.search);
    params.set('pageNum', String(nextPageNum));
    sessionStorage.setItem(HOME_LOAD_MORE_SCROLL_CACHE_KEY, String(window.scrollY));

    // 使用 replace 更新 URL，触发服务端重新渲染
    router.replace(`/?${params.toString()}`, { scroll: false });
  }, [currentPageNum, posts.length, router]);

  // 计算是否还有更多数据
  const hasMore = posts.length < total;

  return (
    <HomePageClient
      posts={posts}
      hasMore={hasMore}
      onLoadMore={handleLoadMore}
      collections={collections}
    />
  );
}
