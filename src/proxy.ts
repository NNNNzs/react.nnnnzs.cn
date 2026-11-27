import { NextResponse, type NextRequest } from 'next/server';
import { decodePostPath, legacyPostPath, postPath } from '@/lib/post-path';
import { findPublicLegacyPost } from '@/services/post-permalink';

export async function proxy(request: NextRequest) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return NextResponse.next();

  const path = legacyPostPath(decodePostPath(request.nextUrl.pathname));
  if (!path) return new NextResponse(null, { status: 404 });
  const post = await findPublicLegacyPost(path);
  if (!post) return new NextResponse(null, { status: 404, headers: { 'Cache-Control': 'no-store' } });
  if (!post.slug) return NextResponse.next();

  const destination = request.nextUrl.clone();
  destination.pathname = postPath(post.slug);
  return NextResponse.redirect(destination, { status: 308, headers: { 'Cache-Control': 'no-store' } });
}

export const config = {
  matcher: '/:year(\\d{4})/:month(\\d{2})/:date(\\d{2})/:title',
};
