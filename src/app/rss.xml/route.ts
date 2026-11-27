/**
 * RSS 2.0 订阅源
 * GET /rss.xml
 *
 * 文章筛选条件与 sitemap 保持一致，仅输出公开且未删除的文章。
 */

import { getPostPublicPath } from "@/lib/post-path";
import { Feed } from 'feed';
import { getPrisma } from '@/lib/prisma';
import { INDEXABLE_POST_WHERE } from '@/lib/post-visibility';
import { getRssBaseUrl, getRssPostUrl } from '@/lib/rss-post-url';

const SITE_NAME = process.env.NEXT_PUBLIC_SITE_NAME || 'NNNNzs';
const SITE_DESCRIPTION = 'Neon Nomad Navigating Night Zones';

/** RSS 2.0 的 author 字段要求邮箱；不公开站长邮箱时省略作者节点。 */
const RSS_AUTHOR_EMAIL = process.env.RSS_AUTHOR_EMAIL?.trim();

/**
 * 强制动态生成，确保订阅源使用数据库中的最新文章数据。
 */
export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

function parseCategories(category: string | null, tags: string | null) {
  const names = [category, ...(tags?.split(',') || [])]
    .map((name) => name?.trim())
    .filter((name): name is string => Boolean(name));

  return [...new Set(names)].map((name) => ({ name }));
}

export async function GET() {
  const baseUrl = getRssBaseUrl();
  const feedUrl = `${baseUrl}/rss.xml`;
  const prisma = await getPrisma();

  const posts = await prisma.tbPost.findMany({
    where: INDEXABLE_POST_WHERE,
    select: {
      path: true,
      slug: true,
      rss_guid: true,
      title: true,
      description: true,
      category: true,
      tags: true,
      date: true,
      updated: true,
      cover: true,
    },
    orderBy: {
      date: 'desc',
    },
  });

  const latestUpdatedAt = posts.reduce<Date | undefined>((latest, post) => {
    const postUpdatedAt = post.updated || post.date;

    if (!postUpdatedAt || (latest && postUpdatedAt <= latest)) {
      return latest;
    }

    return postUpdatedAt;
  }, undefined);

  const feed = new Feed({
    title: SITE_NAME,
    description: SITE_DESCRIPTION,
    id: baseUrl,
    link: baseUrl,
    language: 'zh-CN',
    updated: latestUpdatedAt,
    image: `${baseUrl}/favicon-light.png`,
    favicon: `${baseUrl}/favicon-light.png`,
    copyright: `Copyright © ${new Date().getFullYear()} ${SITE_NAME}`,
    feed: feedUrl,
    feedLinks: {
      rss: feedUrl,
    },
    ...(RSS_AUTHOR_EMAIL
      ? {
          author: {
            name: SITE_NAME,
            email: RSS_AUTHOR_EMAIL,
            link: baseUrl,
          },
        }
      : {}),
  });

  for (const post of posts) {
    if (!post.path || !post.title) {
      continue;
    }

    const articleUrl = getRssPostUrl(baseUrl, getPostPublicPath(post));
    const guid = post.rss_guid ?? articleUrl;

    feed.addItem({
      title: post.title,
      id: guid,
      guid,
      link: articleUrl,
      description: post.description || undefined,
      date: post.updated || post.date || new Date(),
      published: post.date || undefined,
      category: parseCategories(post.category, post.tags),
      // feed@6 derives enclosure MIME from the URL suffix; explicitly use standard image/jpeg for JPG files.
      image: post.cover
        ? /\.jpe?g(?:$|[?#])/i.test(post.cover)
          ? { url: post.cover, type: 'image/jpeg' }
          : post.cover
        : undefined,
      author: RSS_AUTHOR_EMAIL
        ? [
            {
              name: SITE_NAME,
              email: RSS_AUTHOR_EMAIL,
              link: baseUrl,
            },
          ]
        : undefined,
    });
  }

  return new Response(feed.rss2(), {
    headers: {
      'Content-Type': 'application/rss+xml; charset=utf-8',
      'Cache-Control': 'public, max-age=0, s-maxage=900, stale-while-revalidate=3600',
    },
  });
}
