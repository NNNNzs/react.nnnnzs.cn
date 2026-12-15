import { NextResponse, type NextRequest } from 'next/server';
import { decodePostPath, legacyPostPath, postPath } from '@/lib/post-path';
import { TOKEN_KEY } from '@/lib/auth';
import { checkPersonaApprovalSession, personaApprovalLoginPath } from '@/lib/persona-approval-auth';
import { findPublicLegacyPost } from '@/services/post-permalink';

export async function proxy(request: NextRequest) {
  if (request.method !== 'GET' && request.method !== 'HEAD') return NextResponse.next();

  if (request.nextUrl.pathname === '/c/persona-approvals') {
    // 文档请求在开始流式渲染前返回真实 403；页内导航仍由页面守卫拒绝。
    if (request.headers.get('rsc') === '1') return NextResponse.next();
    const session = await checkPersonaApprovalSession(request.cookies.get(TOKEN_KEY)?.value);
    const headers = { 'Cache-Control': 'private, no-store', 'X-Robots-Tag': 'noindex, nofollow' };
    if (session.status === 401) {
      const location = new URL(personaApprovalLoginPath(request.nextUrl.searchParams.get('batch')), request.url);
      return NextResponse.redirect(location, { status: 307, headers });
    }
    if (session.status === 403) {
      const message = '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>未获数字人审批权限</title><main><h1>未获数字人审批权限</h1><p>请联系管理员为你的账号分配数字人审批权限。</p></main></html>';
      return new NextResponse(request.method === 'HEAD' ? null : message, {
        status: 403, headers: { ...headers, 'Content-Type': 'text/html; charset=utf-8' },
      });
    }
    return NextResponse.next();
  }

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
  matcher: ['/:year(\\d{4})/:month(\\d{2})/:date(\\d{2})/:title', '/c/persona-approvals'],
};
