import type { Metadata } from 'next';
import RoomScenePreview from '@/components/cyberpunk/RoomScenePreview';
import type { BookshelfCollection } from '@/components/cyberpunk/furniture/types';
import { getCollectionShowcaseList } from '@/services/collection';
import { getPostList } from '@/services/post';
import type { Post } from '@/types';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export const metadata: Metadata = {
  title: '3D 房间预览 · NNNNzs',
  robots: { index: false, follow: false, nocache: true },
};

async function loadPreviewSceneData(): Promise<{
  posts: Post[];
  collections: BookshelfCollection[];
}> {
  try {
    const [postResult, collectionResult] = await Promise.all([
      getPostList({
        pageNum: 1,
        pageSize: 5,
        hide: '0',
        seo_indexable: true,
      }),
      getCollectionShowcaseList(32, 20),
    ]);

    const collections: BookshelfCollection[] = collectionResult.map((item) => ({
      id: item.id,
      title: item.title,
      slug: item.slug,
      articleCount: item.article_count,
      cover: item.cover,
      background: item.background,
      color: item.color,
      extends_json: item.extends_json,
      articles: item.articles.map((article) => ({
        id: article.id,
        title: article.title || '无标题文章',
        path: article.path,
      })),
    }));

    return {
      posts: postResult.record,
      collections,
    };
  } catch {
    return {
      posts: [],
      collections: [],
    };
  }
}

export default async function RoomPreviewPage() {
  const { posts, collections } = await loadPreviewSceneData();
  return <RoomScenePreview posts={posts} collections={collections} />;
}
