import { cache } from "react";
import { notFound, permanentRedirect } from "next/navigation";
import ArticleDetail, { getArticleMetadata } from "@/app/post/[slug]/ArticleDetail";
import { getPostByPathSegments } from "@/services/post";
import { isPostPermalink } from "@/lib/post-path";

type PageProps = { params: Promise<{ year: string; month: string; date: string; title: string }> };

const getPost = cache((year: string, month: string, date: string, title: string) =>
  getPostByPathSegments([year, month, date, title]),
);

async function loadPost(params: PageProps["params"]) {
  const { year, month, date, title } = await params;
  return getPost(year, month, date, title);
}

export async function generateMetadata({ params }: PageProps) {
  return getArticleMetadata(await loadPost(params));
}

export default async function LegacyPostDetail({ params }: PageProps) {
  const post = await loadPost(params);
  if (!post) notFound();
  if (isPostPermalink(post.path)) permanentRedirect(post.path);
  return <ArticleDetail post={post} />;
}

export const dynamic = "force-dynamic";
