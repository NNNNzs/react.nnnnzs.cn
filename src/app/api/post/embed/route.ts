/**
 * 文章向量化 API
 * POST /api/post/embed
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { embedPost } from '@/services/embedding';
import { requirePermission, hasDataPermission } from '@/lib/permission';
import { POST_EDIT } from '@/constants/permissions';
import { getPostByIdIncludingDeleted } from '@/services/post';
import { successResponse, errorResponse } from '@/dto/response.dto';

/**
 * 向量化请求验证 schema
 */
const embedPostSchema = z.object({
  postId: z.number().int().positive('文章ID必须为正整数'),
  title: z.string().min(1, '标题不能为空'),
  content: z.string().min(1, '内容不能为空'),
  hide: z.enum(['0', '1']).optional(),
});

/**
 * 文章向量化接口
 */
export async function POST(request: NextRequest) {
  try {
    const check = await requirePermission(request, POST_EDIT);
    if ('error' in check) return NextResponse.json(errorResponse(check.error), { status: check.status });

    const body = await request.json();

    // 使用Zod验证输入
    const validationResult = embedPostSchema.safeParse(body);
    if (!validationResult.success) {
      const errorMessages = validationResult.error.issues
        .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
        .join('; ');
      return NextResponse.json(
        errorResponse(`输入验证失败: ${errorMessages}`),
        { status: 400 }
      );
    }

    const { postId, title, content, hide } = validationResult.data;

    const post = await getPostByIdIncludingDeleted(postId);
    if (!post || post.is_delete) return NextResponse.json(errorResponse('文章不存在'), { status: 404 });
    if (!hasDataPermission(check.user, POST_EDIT, post.created_by)) {
      return NextResponse.json(errorResponse('无权限操作此文章'), { status: 403 });
    }
    // 执行向量化
    const result = await embedPost({
      postId,
      title,
      content,
      hide: hide || '0',
    });

    return NextResponse.json(
      successResponse(result, '文章向量化成功')
    );
  } catch (error) {
    console.error('文章向量化失败:', error);
    const errorMessage =
      error instanceof Error ? error.message : '文章向量化失败';
    return NextResponse.json(errorResponse(errorMessage), { status: 500 });
  }
}
