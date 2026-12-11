/**
 * 自动相关推荐组件（服务端组件）
 * 挂在文章详情页：点赞/版本历史之后、评论区之前。
 * 空结果时渲染 null，不占位。
 * 行样式复用 ArticleInCollectionItem（序号 + 小封面 + 标题/简介 + 日期/访客数）。
 */

import Image from "next/image";
import TrackedLink from "@/components/TrackedLink";
import { GA_EVENTS, slugFromPostPath } from "@/lib/ga-events";
import dayjs from "dayjs";
import { EyeOutlined } from "@ant-design/icons";
import { getRelatedPosts } from "@/services/related-posts";
import { optimizeImageUrl, ImageOptimizationType } from "@/lib/image";
import type { SerializedPost } from "@/dto/post.dto";
import type { PostCollectionInfo } from "@/dto/collection.dto";

export default async function RelatedPosts({
  post,
  collections,
}: {
  post: SerializedPost;
  collections: PostCollectionInfo[];
}) {
  const related = await getRelatedPosts(post, collections);
  if (related.length === 0) return null;

  return (
    <section className="mx-auto mt-12 max-w-4xl px-4">
      <h2 className="mb-4 text-xl font-bold text-slate-950 dark:text-white">
        相关阅读
      </h2>
      <div className="space-y-3">
        {related.map((article, index) => (
          <TrackedLink
            key={article.id}
            href={article.path || `/post/${article.id}`}
            eventName={GA_EVENTS.RELATED_POST_CLICK}
            eventParams={{
              source_post: slugFromPostPath(post.path, post.id),
              target_post: slugFromPostPath(article.path, article.id),
              click_position: index + 1,
            }}
            className="block group"
          >
            <div className="flex items-center gap-4 p-4 bg-white rounded-lg hover:shadow-md hover:bg-gray-50 transition-all dark:bg-slate-800 dark:hover:bg-slate-700">
              {/* 序号 */}
              <span className="text-2xl font-bold text-gray-400 group-hover:text-blue-600 w-8 text-center transition-colors dark:text-gray-500 dark:group-hover:text-blue-400">
                {String(index + 1).padStart(2, "0")}
              </span>

              {/* 封面 */}
              {article.cover && (
                <div className="relative w-20 h-12 flex-shrink-0 overflow-hidden rounded">
                  <Image
                    src={optimizeImageUrl(article.cover, ImageOptimizationType.SMALL_THUMBNAIL)}
                    alt={article.title || ""}
                    fill
                    unoptimized={true}
                    className="object-cover"
                    sizes="80px"
                  />
                </div>
              )}

              {/* 内容 */}
              <div className="flex-1 min-w-0">
                <h3 className="font-semibold text-gray-900 group-hover:text-blue-600 transition-colors line-clamp-1 dark:text-white dark:group-hover:text-blue-400">
                  {article.title}
                </h3>
                {article.description && (
                  <p className="text-sm text-gray-500 mt-1 line-clamp-1 dark:text-gray-400">
                    {article.description}
                  </p>
                )}
              </div>

              {/* 日期 + 访客数 */}
              <div className="text-sm text-gray-400 flex-shrink-0 flex items-center gap-3">
                <span>{article.date ? dayjs(article.date).format("YYYY-MM-DD") : ""}</span>
                <span className="flex items-center gap-1">
                  <EyeOutlined />
                  {article.visitors || 0}
                </span>
              </div>

              {/* 箭头 */}
              <div className="text-gray-300 group-hover:text-gray-600 dark:text-gray-600 dark:group-hover:text-gray-400">
                →
              </div>
            </div>
          </TrackedLink>
        ))}
      </div>
    </section>
  );
}
