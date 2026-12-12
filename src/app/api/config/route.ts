/**
 * 创建配置API
 * POST /api/config
 */

import { NextRequest, NextResponse } from 'next/server';
import { createConfig } from '@/services/config';
import { PreloadValueError } from '@/services/config';
import { requirePermission } from '@/lib/permission';
import { CONFIG_EDIT } from '@/constants/permissions';
import { successResponse, errorResponse } from '@/dto/response.dto';
import type { ApiDescriptor } from '@/types/api-descriptor';
import { revalidateTag } from 'next/cache';
import { isCollectionHomeVisualKey } from '@/services/collection-home-visual';

/** 接口自描述信息 */
export const descriptor: ApiDescriptor = {
  code: 'config_create',
  name: '创建配置',
  module: 'config',
  method: 'POST',
  permissionCode: CONFIG_EDIT,
  inputSchema: {
    type: 'object',
    properties: {
      key: { type: 'string', description: '配置键' },
      value: { type: 'string', description: '配置值' },
      title: { type: 'string', description: '配置标题' },
      remark: { type: 'string', description: '备注' },
    },
    required: ['key', 'value'],
  },
};

export async function POST(request: NextRequest) {
  try {
    // 权限检查
    const check = await requirePermission(request, CONFIG_EDIT);
    if ('error' in check) {
      return NextResponse.json(errorResponse(check.error), { status: check.status });
    }
    const body = await request.json();
    const result = await createConfig(body);

    if (isCollectionHomeVisualKey(result.key)) {
      revalidateTag('collections-home-visual', {});
    }

    return NextResponse.json(successResponse(result, '创建成功'));
  } catch (error) {
    if (error instanceof PreloadValueError) {
      return NextResponse.json(errorResponse(error.message), { status: 400 });
    }
    console.error('创建配置失败:', error);
    const errorMessage = error instanceof Error ? error.message : '创建配置失败';
    return NextResponse.json(errorResponse(errorMessage), { status: 500 });
  }
}
