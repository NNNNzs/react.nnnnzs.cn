/**
 * 创建合集 API
 * POST /api/collection/create
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requirePermission } from '@/lib/permission';
import { COLLECTION_CREATE } from '@/constants/permissions';
import { successResponse, errorResponse } from '@/dto/response.dto';
import { createCollection } from '@/services/collection';
import type { ApiDescriptor } from '@/types/api-descriptor';
import { collectionVisualConfigSchema } from '@/lib/collection-visual';
import { collectCollectionEntityCacheImpact } from '@/lib/cache-impact';
import { scheduleCacheImpact } from '@/services/cache-refresh';

/** 接口自描述信息 */
export const descriptor: ApiDescriptor = {
  code: 'collection_create',
  name: '创建合集',
  module: 'collection',
  method: 'POST',
  permissionCode: COLLECTION_CREATE,
  cacheTags: ['collection'],
  inputSchema: {
    type: 'object',
    properties: {
      title: { type: 'string', description: '合集标题' },
      slug: { type: 'string', description: 'URL路径（小写字母、数字、连字符）' },
      description: { type: 'string', description: '合集描述' },
      cover: { type: 'string', description: '封面图URL' },
      background: { type: 'string', description: '背景图URL' },
      color: { type: 'string', description: '主题色，如 #2563eb' },
      sort_order: { type: 'number', description: '合集全局排序：越大越靠前' },
      extends_json: { type: 'object', description: '版本化日间/夜间视觉配置' },
    },
    required: ['title', 'slug'],
  },
};

// 定义合集创建的验证schema
const createCollectionSchema = z.object({
  title: z.string().min(1, '标题不能为空').max(255, '标题不能超过255个字符'),
  slug: z.string().min(1, 'slug不能为空').max(191, 'slug不能超过191个字符').regex(/^[a-z0-9-]+$/, 'slug只能包含小写字母、数字和连字符'),
  description: z.string().max(1000, '描述不能超过1000个字符').optional().nullable(),
  cover: z.string().url('无效的 URL').optional().nullable(),
  background: z.string().url('无效的 URL').optional().nullable(),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/, '颜色必须是十六进制格式，如 #2563eb').optional().nullable(),
  sort_order: z.number().int().optional(),
  extends_json: collectionVisualConfigSchema.optional().nullable(),
}).strict();

export async function POST(request: NextRequest) {
  try {
    // 权限检查
    const check = await requirePermission(request, COLLECTION_CREATE);
    if ('error' in check) {
      return NextResponse.json(errorResponse(check.error), { status: check.status });
    }
    const { user } = check;

    const body = await request.json();

    // 使用Zod验证输入
    const validationResult = createCollectionSchema.safeParse(body);
    if (!validationResult.success) {
      const errorMessages = validationResult.error.issues
        .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
        .join('; ');
      return NextResponse.json(
        errorResponse(`输入验证失败: ${errorMessages}`),
        { status: 400 }
      );
    }

    const result = await createCollection({
      ...validationResult.data,
      created_by: user.id,
    });

    scheduleCacheImpact(collectCollectionEntityCacheImpact({
      after: result,
      posts: [],
    }));

    return NextResponse.json(successResponse(result, '创建成功'));
  } catch (error) {
    console.error('创建合集失败:', error);
    return NextResponse.json(errorResponse('创建合集失败'), { status: 500 });
  }
}
