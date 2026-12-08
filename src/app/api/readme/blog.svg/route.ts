import type { NextRequest } from 'next/server';
import { getPrisma } from '@/lib/prisma';
import { PUBLIC_POST_WHERE } from '@/lib/post-visibility';
import {
  normalizeBlogCardTheme,
  parseBlogCardLimit,
  renderBlogCardSvg,
  type BlogCardPost,
} from '@/lib/readme-blog-card';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const SVG_CONTENT_TYPE = 'image/svg+xml;charset=utf-8';
const SUCCESS_CACHE_CONTROL = 'public, max-age=0, s-maxage=300, stale-while-revalidate=60';

function svgResponse(svg: string, status: number, cacheControl: string): Response {
  return new Response(svg, {
    status,
    headers: {
      'Content-Type': SVG_CONTENT_TYPE,
      'Cache-Control': cacheControl,
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export async function GET(request: NextRequest): Promise<Response> {
  const theme = normalizeBlogCardTheme(request.nextUrl.searchParams.get('theme'));
  const limit = parseBlogCardLimit(request.nextUrl.searchParams.get('limit'));

  try {
    const prisma = await getPrisma();
    const posts = await prisma.tbPost.findMany({
      where: PUBLIC_POST_WHERE,
      take: limit,
      select: {
        path: true,
        slug: true,
        title: true,
        category: true,
        date: true,
      },
      orderBy: [{ date: 'desc' }, { id: 'desc' }],
    });

    if (posts.length === 0) {
      return svgResponse(
        renderBlogCardSvg([], theme),
        404,
        'public, max-age=0, s-maxage=60, stale-while-revalidate=30',
      );
    }

    return svgResponse(
      renderBlogCardSvg(posts as BlogCardPost[], theme),
      200,
      SUCCESS_CACHE_CONTROL,
    );
  } catch {
    return svgResponse(
      renderBlogCardSvg([], theme),
      503,
      'no-store',
    );
  }
}
