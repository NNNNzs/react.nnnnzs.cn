import React, { cache, Suspense } from "react";
import { Metadata } from "next";
import { Tag } from "antd";
import {
  EyeOutlined,
  HeartOutlined,
  CalendarOutlined,
} from "@ant-design/icons";

import dayjs from "dayjs";
import { getPostCacheVersion } from "@/lib/post-cache-version";

import { getCollectionsByPostId } from "@/services/collection";
import PostLikeButton from "./PostLikeButton";
import PostVisitorTracker from "./PostVisitorTracker";
import PostShareButton from "./PostShareButton";
import MarkdownPreview from "@/components/MarkdownPreview";
import CommentSection from "@/components/CommentSection";
import SetCurrentPost from "@/components/SetCurrentPost";
import PostVersionHistory from "@/components/PostVersionHistory";
import ArticleCollections from "@/components/ArticleCollections";
import RelatedPosts from "@/components/RelatedPosts";
import ArticlePageTracker from "@/components/ArticlePageTracker";
import { slugFromPostPath } from "@/lib/ga-events";
import { formatShanghaiDateTime } from "@/lib/date-time";
import type { Post } from "@/types";
import type { PostCollectionInfo } from "@/dto/collection.dto";
import { createSeoDescription } from "@/lib/seo-content";
import { getSiteUrl, toAbsoluteSiteUrl } from "@/lib/site-url";

/**
 * 获取文章所属合集
 * 使用 React cache 缓存
 */
const getPostCollections = cache(
  async (postId: number): Promise<PostCollectionInfo[]> => {
    try {
      return await getCollectionsByPostId(postId);
    } catch (error) {
      console.error("❌ 获取文章合集失败:", error);
      return [];
    }
  }
);

/**
 * 生成 SEO Metadata
 */
export function getArticleMetadata(post: Post | null): Metadata {
  if (!post) {
    return {
      title: "文章不存在",
    };
  }

  const description = createSeoDescription(
    post.description,
    post.content,
    `${post.title || '文章'} - NNNNzs`,
  );

  const coverImages = post.cover ? [post.cover] : undefined;
  const canonicalUrl = toAbsoluteSiteUrl(post.path);

  return {
    title: `${post.title} | 博客`,
    description,
    alternates: { canonical: canonicalUrl },
    robots: post.seo_indexable
      ? { index: true, follow: true }
      : { index: false, follow: true },
    keywords:
      Array.isArray(post.tags) && post.tags.length > 0
        ? post.tags.join(",")
        : undefined,
    openGraph: {
      title: post.title || undefined,
      description,
      type: "article",
      publishedTime: post.date ? String(post.date) : undefined,
      modifiedTime: post.updated ? String(post.updated) : undefined,
      images: coverImages,
      tags:
        Array.isArray(post.tags) && post.tags.length > 0
          ? post.tags
          : undefined,
      url: canonicalUrl,
    },
    twitter: {
      card: "summary_large_image",
      title: post.title || undefined,
      description,
      images: coverImages,
    },
  };
}

/**
 * 页面组件（服务端渲染）
 */
export default async function ArticleDetail({ post }: { post: Post }) {
    // 获取文章所属合集
    const collections = await getPostCollections(post.id);
    // GA4 埋点用的文章 slug（SerializedPost 没有 slug 字段，从 path 派生）
    const postSlug = slugFromPostPath(post.path, post.id);
    const description = createSeoDescription(
      post.description,
      post.content,
      `${post.title || '文章'} - NNNNzs`,
    );
    const canonicalUrl = toAbsoluteSiteUrl(post.path);
    const siteUrl = getSiteUrl();
    const breadcrumbItems = [
      { "@type": "ListItem", position: 1, name: "首页", item: siteUrl },
      ...(post.category
        ? [{
            "@type": "ListItem",
            position: 2,
            name: post.category,
            item: toAbsoluteSiteUrl(`/categories/${encodeURIComponent(post.category)}`),
          }]
        : []),
      {
        "@type": "ListItem",
        position: post.category ? 3 : 2,
        name: post.title || "文章",
        item: canonicalUrl,
      },
    ];

    return (
      <>
        <meta
          name="post-cache-debug"
          data-post-id={post.id}
          data-post-updated-at={formatShanghaiDateTime(post.updated)}
          data-post-cache-version={getPostCacheVersion(post)}
        />
        {/* 将文章信息传递给 Header 组件 */}
        <SetCurrentPost post={post} />

        {/* GA4 文章浏览埋点：mount 发一次 view_article */}
        <ArticlePageTracker
          postSlug={postSlug}
          category={post.category}
          tags={post.tags}
          collectionSlugs={collections.map((c) => c.slug)}
          wordCount={post.content?.length ?? 0}
        />

        {/* 结构化数据（JSON-LD） */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@type": "BlogPosting",
              "@id": `${canonicalUrl}#article`,
              url: canonicalUrl,
              mainEntityOfPage: { "@type": "WebPage", "@id": canonicalUrl },
              headline: post.title,
              description,
              image: post.cover,
              datePublished: post.date,
              dateModified: post.updated,
              author: {
                "@type": "Person",
                name: "nnnnzs",
                url: "https://github.com/NNNNzs",
              },
              publisher: {
                "@type": "Person",
                name: "NNNNzs",
                url: siteUrl,
              },
              isPartOf: {
                "@type": "Blog",
                name: "NNNNzs",
                url: siteUrl,
              },
              keywords:
                Array.isArray(post.tags) && post.tags.length > 0
                  ? post.tags.join(",")
                  : undefined,
            }).replace(/</g, "\\u003c"),
          }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              "@context": "https://schema.org",
              "@type": "BreadcrumbList",
              itemListElement: breadcrumbItems,
            }).replace(/</g, "\\u003c"),
          }}
        />

        <article className="mx-auto max-w-4xl px-4 py-8 relative">
          {/* 文章头部 */}
          <header className="mb-8 border-b pb-8">
            <h1 className="mb-4 text-4xl font-bold text-slate-950 dark:text-white">
              {post.title}
            </h1>

            {/* 元信息 */}
            <div className="flex flex-wrap items-center gap-4 text-sm text-gray-500">
              <span className="flex items-center">
                <CalendarOutlined className="mr-1" />
                {dayjs(post.date).format("YYYY年MM月DD日")}
              </span>
              <span className="flex items-center">
                <EyeOutlined className="mr-1" />
                <PostVisitorTracker
                  postId={post.id}
                  initialCount={post.visitors || 0}
                />
              </span>
              <span className="flex items-center">
                <HeartOutlined className="mr-1" />
                {post.likes || 0} 人喜欢
              </span>
              <PostShareButton url={canonicalUrl} postSlug={postSlug} />
            </div>

            {/* 标签 */}
            {Array.isArray(post.tags) && post.tags.length > 0 && (
              <div className="mt-4 flex flex-wrap gap-2">
                {post.tags.map((tag, index) => (
                  <Tag key={index} color="blue">
                    {tag}
                  </Tag>
                ))}
              </div>
            )}
          </header>

          {/* 所属合集 */}
          {collections && collections.length > 0 && (
            <ArticleCollections collections={collections} />
          )}

          {/* 文章内容 */}
          <div className="prose prose-lg dark:prose-invert max-w-none">
            <MarkdownPreview
              showMdCatalog={true}
              content={post.content || ""}
            />
          </div>

          {/* 点赞按钮和版本历史 */}
          <div className="mt-8 flex items-center justify-center gap-4 border-t pt-8">
            <PostLikeButton postId={post.id} initialLikes={post.likes || 0} postSlug={postSlug} />
            <PostVersionHistory postId={post.id} />
          </div>
        </article>

        {/* 相关阅读 */}
        <RelatedPosts post={post} collections={collections} />

        {/* 评论区 */}
        <div className="mt-12 px-4">
          <Suspense
            fallback={
              <div className="text-center py-8 text-slate-500">
                加载评论中...
              </div>
            }
          >
            <CommentSection postId={post.id} postSlug={postSlug} />
          </Suspense>
        </div>
      </>
    );
}
