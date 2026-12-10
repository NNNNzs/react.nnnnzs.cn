/**
 * 调整合集全局顺序 API
 * PUT /api/collections/sort
 * 与 /api/collection/[id]/posts/sort 对应，只是排的是合集本身而不是合集内文章。
 * 缓存失效只覆盖首页与合集列表页，文章页的相关推荐靠 ISR 3600 自然过期（最长 1 小时）。
 */

import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { requirePermission } from '@/lib/permission';
import { COLLECTION_EDIT } from '@/constants/permissions';
import { successResponse, errorResponse } from '@/dto/response.dto';
import { updateCollectionsOrder } from '@/services/collection';
import { normalizeCacheImpactPlan, PUBLIC_PAGE_PATHS } from '@/lib/cache-impact';
import { scheduleCacheImpact } from '@/services/cache-refresh';

// 调整合集全局顺序验证 schema
const updateCollectionsOrderSchema = z.object({
  orders: z.array(z.object({
    collection_id: z.coerce.number(),
    sort_order: z.number(),
  })).min(1, '至少需要一个合集'),
});

export async function PUT(request: NextRequest) {
  try {
    // 权限检查
    const check = await requirePermission(request, COLLECTION_EDIT);
    if ('error' in check) {
      return NextResponse.json(errorResponse(check.error), { status: check.status });
    }

    const body = await request.json();

    // 使用 Zod 验证输入
    const validationResult = updateCollectionsOrderSchema.safeParse(body);
    if (!validationResult.success) {
      const errorMessages = validationResult.error.issues
        .map((issue) => `${issue.path.join('.')}: ${issue.message}`)
        .join('; ');
      return NextResponse.json(
        errorResponse(`输入验证失败: ${errorMessages}`),
        { status: 400 }
      );
    }

    await updateCollectionsOrder(validationResult.data.orders);

    // 只失效首页与合集列表页；文章页靠 ISR 自然过期
    const paths = [PUBLIC_PAGE_PATHS.home, PUBLIC_PAGE_PATHS.collectionsIndex];
    scheduleCacheImpact(normalizeCacheImpactPlan({
      source: 'collection',
      nextTags: ['collection', 'collection-list', 'collections'],
      nextPaths: paths,
      warmupTargets: paths.map((path) => ({ path })),
      cdnPagePaths: paths,
      cdnAssetUrls: [],
    }));

    return NextResponse.json(successResponse(null, '合集排序调整成功'));
  } catch (error) {
    console.error('调整合集全局顺序失败:', error);
    return NextResponse.json(errorResponse('调整合集全局顺序失败'), { status: 500 });
  }
}
