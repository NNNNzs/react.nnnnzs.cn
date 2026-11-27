/**
 * 按正式路径或历史路径获取公开文章。
 * GET /api/post/by-path/[...path]
 *
 */

import { NextRequest, NextResponse } from 'next/server';
import { getPostByPathSegments } from '@/services/post';
import { successResponse, errorResponse } from '@/dto/response.dto';

/**
 * 获取文章详情（支持缓存标签）
 */
export async function GET(
  _request: NextRequest,
  context: { params: Promise<{ path: string[] }> }
) {
  try {
    const { path } = await context.params;

    if (!path || path.length === 0) {
      return NextResponse.json(errorResponse('路径参数不能为空'), { status: 400 });
    }

    const post = await getPostByPathSegments(path);

    if (!post) {
      return NextResponse.json(errorResponse('文章不存在'), { status: 404 });
    }

    return NextResponse.json(successResponse(post), {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    console.error('❌ 获取文章详情失败:', error);
    return NextResponse.json(errorResponse('获取文章详情失败'), {
      status: 500,
    });
  }
}

/**
 * 配置缓存策略
 */
export const dynamic = 'force-dynamic';
