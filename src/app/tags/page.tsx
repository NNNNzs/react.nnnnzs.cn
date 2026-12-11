/**
 * 标签页
 */

import React from 'react';
import type { Metadata } from 'next';
import TrackedLink from '@/components/TrackedLink';
import { GA_EVENTS } from '@/lib/ga-events';
import { Empty } from 'antd';
import { unstable_cache } from 'next/cache';
import { TagOutlined } from '@ant-design/icons';
import Banner from '@/components/Banner';
import { getAllTags } from '@/services/tag';

/**
 * 获取所有标签（使用 unstable_cache + 缓存标签）
 */
const getCachedAllTags = unstable_cache(
  async () => {
    return await getAllTags();
  },
  ['tags', 'tag-list'],
  {
    revalidate: 3600,
    tags: ['tags', 'tag-list'],
  }
);

export const revalidate = 3600;

export const metadata: Metadata = {
  title: '文章标签 - NNNNzs',
  description: '按技术主题与实践方向浏览 NNNNzs 的博客文章标签。',
  alternates: { canonical: '/tags' },
  robots: { index: false, follow: true },
};

export default async function TagsPage() {
  const tags = await getCachedAllTags();

  return (
    <div>
      {/* 横幅 */}
      <Banner title="标签" subtitle="按标签浏览文章" />

      {/* 标签列表 */}
      <div className="container mx-auto px-4 py-8">
        {tags.length === 0 ? (
          <Empty description="暂无标签" />
        ) : (
          <div className="grid gap-6 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
            {tags.map(([tag, count]: [string, number]) => (
              <TrackedLink
                key={tag}
                href={`/tags/${encodeURIComponent(tag)}`}
                eventName={GA_EVENTS.TAG_CLICK}
                eventParams={{ tag_name: tag, source: 'tags' }}
                className="group"
              >
                <div className="relative h-32 overflow-hidden rounded-lg bg-linear-to-br from-blue-500 to-purple-600 p-6 shadow-md transition-all hover:shadow-xl">
                  {/* 装饰背景 */}
                  <div className="absolute inset-0 opacity-10">
                    <div className="absolute right-0 top-0 h-24 w-24 rounded-full bg-white blur-2xl" />
                    <div className="absolute bottom-0 left-0 h-24 w-24 rounded-full bg-white blur-2xl" />
                  </div>

                  {/* 内容 */}
                  <div className="relative flex h-full flex-col justify-between">
                    <div className="flex items-center space-x-2">
                      <TagOutlined className="text-2xl text-white" />
                      <h3 className="text-xl font-bold text-white line-clamp-1">
                        {tag}
                      </h3>
                    </div>
                    <div className="text-right">
                      <p className="text-sm text-white/90">
                        {count} 篇文章
                      </p>
                    </div>
                  </div>

                  {/* Hover效果 */}
                  <div className="absolute inset-0 bg-black/0 transition-colors group-hover:bg-black/10" />
                </div>
              </TrackedLink>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
