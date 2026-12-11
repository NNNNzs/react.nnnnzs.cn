/**
 * 文章页浏览埋点（客户端组件）。
 * mount 时发一次 view_article，带文章元数据；用 ref 守卫避免重复发送。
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
    trackGaEvent(GA_EVENTS.VIEW_ARTICLE, {
      post_slug: postSlug,
      post_category: category || '(none)',
      post_tags: joinTagList(tags),
      post_collections: (collectionSlugs || []).join(','),
      word_count: bucketWordCount(wordCount),
    });
  }, [postSlug, category, tags, collectionSlugs, wordCount]);

  return null;
}
