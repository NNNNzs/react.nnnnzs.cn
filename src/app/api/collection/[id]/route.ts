/**
 * 合集管理 API (更新、删除)
 * PUT /api/collection/[id]
 * DELETE /api/collection/[id]
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requirePermission } from '@/lib/permission';
import { COLLECTION_VIEW, COLLECTION_EDIT, COLLECTION_DELETE } from '@/constants/permissions';
import { successResponse, errorResponse } from '@/dto/response.dto';
import {
  updateCollection,
  deleteCollection,
  getCollectionById,
  getCollectionArticlesForManagement,
} from '@/services/collection';
import type { ApiDescriptor } from '@/types/api-descriptor';
import { collectionVisualConfigSchema } from '@/lib/collection-visual';
import { collectCollectionEntityCacheImpact } from '@/lib/cache-impact';
import { scheduleCacheImpact } from '@/services/cache-refresh';
import { bestEffortCacheRead } from '@/services/cache-impact-snapshot';

/** 获取合集管理详情接口描述 */
export const getDescriptor: ApiDescriptor = {
  code: 'collection_get',
  name: '获取合集管理详情',
  module: 'collection',
  method: 'GET',
  permissionCode: COLLECTION_VIEW,
  inputSchema: {
    type: 'object',
    properties: {
      id: { type: 'number', description: '合集ID' },
    },
    required: ['id'],
  },
};

/** 更新合集接口描述 */
export const updateDescriptor: ApiDescriptor = {
  code: 'collection_update',
  name: '编辑合集',
  module: 'collection',
  method: 'PUT',
  permissionCode: COLLECTION_EDIT,
  cacheTags: ['collection'],
  inputSchema: {
    type: 'object',
    properties: {
      id: { type: 'number', description: '合集ID' },
      title: { type: 'string', description: '合集标题' },
      slug: { type: 'string', description: 'URL路径' },
      description: { type: 'string', description: '合集描述' },
      cover: { type: 'string', description: '封面图URL' },
      background: { type: 'string', description: '背景图URL' },
      color: { type: 'string', description: '主题色' },
      status: { type: 'string', description: '状态：1-正常，0-隐藏' },
      sort_order: { type: 'number', description: '合集全局排序：越大越靠前' },
      extends_json: { type: 'object', description: '版本化日间/夜间视觉配置' },
    },
    required: ['id'],
  },
};

/** 删除合集接口描述 */
export const deleteDescriptor: ApiDescriptor = {
  code: 'collection_delete',
  name: '删除合集',
  module: 'collection',
  method: 'DELETE',
  permissionCode: COLLECTION_DELETE,
  cacheTags: ['collection'],
  inputSchema: {
    type: 'object',
    properties: {
      id: { type: 'number', description: '合集ID' },
    },
    required: ['id'],
  },
};

// 定义合集更新的验证schema
const updateCollectionSchema = z.object({
  title: z.string().min(1, '标题不能为空').max(255, '标题不能超过255个字符').optional(),
  slug: z.string().min(1, 'slug不能为空').max(191, 'slug不能超过191个字符').regex(/^[a-z0-9-]+$/, 'slug只能包含小写字母、数字和连字符').optional(),
  description: z.string().max(1000, '描述不能超过1000个字符').optional().nullable(),
  cover: z.string().url('无效的 URL').optional().nullable(),
  background: z.string().url('无效的 URL').optional().nullable(),
  color: z.string().regex(/^#[0-9A-Fa-f]{6}$/, '颜色必须是十六进制格式，如 #2563eb').optional().nullable(),
  status: z.enum(['0', '1']).optional(),
  sort_order: z.number().int().optional(),
  extends_json: collectionVisualConfigSchema.optional().nullable(),
}).strict();

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const check = await requirePermission(request, COLLECTION_VIEW);
    if ('error' in check) {
      return NextResponse.json(errorResponse(check.error), { status: check.status });
    }

    const { id } = await params;
    const collectionId = Number.parseInt(id, 10);
    if (!Number.isInteger(collectionId) || collectionId <= 0) {
      return NextResponse.json(errorResponse('无效的合集 ID'), { status: 400 });
    }

    const collection = await getCollectionById(collectionId);
    if (!collection) {
      return NextResponse.json(errorResponse('合集不存在'), { status: 404 });
    }

    return NextResponse.json(successResponse(collection), {
      headers: { 'Cache-Control': 'no-store' },
    });
  } catch (error) {
    console.error('获取合集管理详情失败:', error);
    return NextResponse.json(errorResponse('获取合集信息失败'), { status: 500 });
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    // 权限检查
    const check = await requirePermission(request, COLLECTION_EDIT);
    if ('error' in check) {
      return NextResponse.json(errorResponse(check.error), { status: check.status });
    }
    const { id } = await params;
    const collectionId = parseInt(id, 10);

    if (isNaN(collectionId)) {
      return NextResponse.json(errorResponse('无效的合集 ID'), { status: 400 });
    }

    const body = await request.json();

    // 使用Zod验证输入
    const validationResult = updateCollectionSchema.safeParse(body);
    if (!validationResult.success) {
      const errorMessages = validationResult.error.issues
        .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
        .join('; ');
      return NextResponse.json(
        errorResponse(`输入验证失败: ${errorMessages}`),
        { status: 400 }
      );
    }

    // 转换 status 为数字
    const updateData = {
      ...validationResult.data,
      status: validationResult.data.status === undefined
        ? undefined
        : Number.parseInt(validationResult.data.status, 10),
      updated_by: check.user.id,
    };

    // 获取更新前的合集（用于清除旧 slug 的缓存）
    const [oldCollection, affectedPosts] = await Promise.all([
      bestEffortCacheRead(
        `collection:${collectionId}:before-update`,
        () => getCollectionById(collectionId),
        null,
      ),
      bestEffortCacheRead(
        `collection:${collectionId}:posts-before-update`,
        async () => await getCollectionArticlesForManagement(collectionId) || [],
        [],
      ),
    ]);

    const result = await updateCollection(collectionId, updateData);

    if (!result) {
      return NextResponse.json(errorResponse('合集不存在'), { status: 404 });
    }

    scheduleCacheImpact(collectCollectionEntityCacheImpact({
      before: oldCollection,
      after: result,
      posts: affectedPosts,
    }));

    return NextResponse.json(successResponse(result, '更新成功'));
  } catch (error) {
    console.error('更新合集失败:', error);
    return NextResponse.json(errorResponse('更新合集失败'), { status: 500 });
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    // 权限检查
    const check = await requirePermission(request, COLLECTION_DELETE);
    if ('error' in check) {
      return NextResponse.json(errorResponse(check.error), { status: check.status });
    }
    const { id } = await params;
    const collectionId = parseInt(id, 10);

    if (isNaN(collectionId)) {
      return NextResponse.json(errorResponse('无效的合集 ID'), { status: 400 });
    }

    // 获取合集信息（用于清除缓存）
    const [collection, affectedPosts] = await Promise.all([
      bestEffortCacheRead(
        `collection:${collectionId}:before-delete`,
        () => getCollectionById(collectionId),
        null,
      ),
      bestEffortCacheRead(
        `collection:${collectionId}:posts-before-delete`,
        async () => await getCollectionArticlesForManagement(collectionId) || [],
        [],
      ),
    ]);
    const success = await deleteCollection(collectionId);

    if (!success) {
      return NextResponse.json(errorResponse('合集不存在'), { status: 404 });
    }

    scheduleCacheImpact(collectCollectionEntityCacheImpact({
      before: collection,
      after: null,
      posts: affectedPosts,
    }));

    return NextResponse.json(successResponse(null, '删除成功'));
  } catch (error) {
    console.error('删除合集失败:', error);
    return NextResponse.json(errorResponse('删除合集失败'), { status: 500 });
  }
}
