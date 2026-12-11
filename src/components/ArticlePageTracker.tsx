/**
 * 文章页浏览埋点（客户端组件）。
 * mount 时发一次 view_article，带文章元数据；用 ref 守卫避免重复发送。
 * 首访直接打开文章时 gtag 可能尚未就绪：trackGaEvent 内部用共用就绪队列
 * 排队等就绪后再发（5 秒未就绪则丢弃），不会像旧实现那样直接丢弃；
 * 等待期间已切页则不发（onlyIfPath 守卫）。
 * 注意：view_article 与自研 visitors 口径不同（见 plan.md §1 对账规则），不追求相等。
 */

'use client';

import { useEffect, useRef } from 'react';
import { GA_EVENTS, bucketWordCount, joinTagList, trackGaEvent } from '@/lib/ga-events';

interface ArticlePageTrackerProps {
  postSlug: string;
  category?: string | null;
  tags?: string[];
  collectionSlugs?: string[];
  wordCount: number;
}

export default function ArticlePageTracker({
  postSlug,
  category,
  tags,
  collectionSlugs,
  wordCount,
}: ArticlePageTrackerProps) {
  const sentRef = useRef(false);

  useEffect(() => {
    if (sentRef.current) return;
    sentRef.current = true;
    trackGaEvent(
      GA_EVENTS.VIEW_ARTICLE,
      {
        post_slug: postSlug,
        post_category: category || '(none)',
        post_tags: joinTagList(tags),
        post_collections: (collectionSlugs || []).join(','),
        word_count: bucketWordCount(wordCount),
      },
      // 首访直达文章时，gtag 就绪前排队；等待期间已切页则丢弃
      { onlyIfPath: window.location.pathname },
    );
  }, [postSlug, category, tags, collectionSlugs, wordCount]);

  return null;
}
