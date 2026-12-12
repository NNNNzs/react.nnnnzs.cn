import { cache } from "react";
import { notFound, permanentRedirect } from "next/navigation";
import { postPath } from "@/lib/post-path";
import { getPostByPathSegments } from "@/services/post";
import { getPreloadPosts, loadPreloadConfig } from "@/services/post-preload";
import ArticleDetail, { getArticleMetadata } from "./ArticleDetail";

type PageProps = { params: Promise<{ slug: string }> };

const getPost = cache(async (slug: string) => {
  const post = await getPostByPathSegments(["post", slug]);
  if (post && post.path !== postPath(slug)) permanentRedirect(post.path);
  return post;
});

export async function generateMetadata({ params }: PageProps) {
  return getArticleMetadata(await getPost((await params).slug));
}

export default async function PostDetail({ params }: PageProps) {
  const post = await getPost((await params).slug);
  if (!post) notFound();
  return <ArticleDetail post={post} />;
}

export async function generateStaticParams() {
  try {
    const { build } = await loadPreloadConfig();
    const posts = await getPreloadPosts("build", build);
    return posts.map(({ slug }) => ({ slug }));
  } catch (error) {
    console.warn("[build] 文章候选查询失败，使用按需 ISR", error);
    return [];
  }
}

export const dynamicParams = true;
export const revalidate = 3600;
