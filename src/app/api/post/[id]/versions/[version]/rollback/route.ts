/**
 * 回滚到指定版本 API
 * POST /api/post/[id]/versions/[version]/rollback
 */

import { NextRequest, NextResponse } from 'next/server';
import { successResponse, errorResponse } from '@/dto/response.dto';
import { rollbackArticle, EditArticleError } from '@/modules/post';
import { requirePermission } from '@/lib/permission';
import { POST_EDIT } from '@/constants/permissions';

/**
 * 回滚到指定版本
 */
export async function POST(
  request: NextRequest,
  context: {
    params: Promise<{ id: string; version: string }>;
  }
) {
  try {
    const check = await requirePermission(request, POST_EDIT);
    if ('error' in check) {
      return NextResponse.json(errorResponse(check.error), { status: check.status });
    }

    const { id, version } = await context.params;
    const postId = Number(id);
    const versionNum = Number(version);

    if (isNaN(postId) || isNaN(versionNum)) {
      return NextResponse.json(errorResponse('无效的参数'), { status: 400 });
    }
    const versionRecord = await rollbackArticle(check.user, postId, versionNum);
    return NextResponse.json(successResponse(versionRecord, '回滚成功，已创建新版本'));
  } catch (error) {
    if (error instanceof EditArticleError) {
      return NextResponse.json(errorResponse(error.message), { status: error.status });
    }
    console.error('回滚版本失败:', error);
    const errorMessage =
      error instanceof Error ? error.message : '回滚版本失败';
    return NextResponse.json(errorResponse(errorMessage), {
      status: 500,
    });
  }
}
