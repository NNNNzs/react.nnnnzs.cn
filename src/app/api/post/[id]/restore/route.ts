/**
 * 恢复软删除文章 API
 * POST /api/post/[id]/restore
 */

import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/permission';
import { POST_RESTORE } from '@/constants/permissions';
import { successResponse, errorResponse } from '@/dto/response.dto';
import { restoreArticle, EditArticleError } from '@/modules/post';

export async function POST(
  request: NextRequest,
  context: { params: Promise<{ id: string }> },
) {
  try {
    const check = await requirePermission(request, POST_RESTORE);
    if ('error' in check) {
      return NextResponse.json(errorResponse(check.error), { status: check.status });
    }

    const { id } = await context.params;
    const postId = Number(id);
    if (!Number.isInteger(postId) || postId <= 0) {
      return NextResponse.json(errorResponse('无效的文章 ID'), { status: 400 });
    }

    const restored = await restoreArticle(check.user, postId);
    return NextResponse.json(successResponse(restored, '恢复成功'));
  } catch (error) {
    if (error instanceof EditArticleError) {
      return NextResponse.json(errorResponse(error.message), { status: error.status });
    }
    console.error('恢复文章失败:', error);
    return NextResponse.json(
      errorResponse(error instanceof Error ? error.message : '恢复文章失败'),
      { status: 500 },
    );
  }
}
